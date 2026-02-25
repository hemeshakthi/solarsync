"""
RL Controller — Solar Grid Curtailment Management
Tamil Nadu Solar Grid, India

A Gymnasium environment that simulates one 24-hour operating day for a
solar farm connected to the TANGEDCO grid, paired with a PPO agent trained
to eliminate curtailment by dispatching batteries, adjusting factory loads,
and managing grid import/export.

Classes
───────
  SolarGridEnv   — Gymnasium Env (observation=15 dims, action=7 dims)
  PPOController  — Inference wrapper around a trained PPO checkpoint

Helpers
───────
  make_solar_env()  — factory function for SB3's DummyVecEnv
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import gymnasium as gym
from gymnasium import spaces

# ─────────────────────────────────────────────────────────────────────────────
# CONSTANTS
# ─────────────────────────────────────────────────────────────────────────────

# Grid / plant physics
GRID_CAPACITY_MW    = 15_000.0   # TANGEDCO nominal grid capacity
THERMAL_MW          = 10_000.0   # Constant thermal baseload assumption
FARM_BATTERY_MWH    = 500.0      # Solar farm battery energy capacity
FACTORY_BATTERY_MWH = 100.0      # Each factory's battery energy capacity
SOLAR_PEAK_MW       = 800.0      # Typical peak solar at Ramanathapuram
SOLAR_FIRST_HOUR    = 6          # No generation before this hour
SOLAR_LAST_HOUR     = 18         # No generation after this hour

# Frequency droop: 0.1 Hz change per 1000 MW supply-demand imbalance
FREQ_DROOP_HZ_PER_MW = 1e-4

# ─────────────────────────────────────────────────────────────────────────────
# CLASS 1: SolarGridEnv
# ─────────────────────────────────────────────────────────────────────────────

class SolarGridEnv(gym.Env):
    """
    Single-day (24-step) Gymnasium environment for solar curtailment control.

    Observation space  (15 dims, all normalised to [0, 1])
    ──────────────────
    Index  Name                    Raw range
    ─────  ──────────────────────  ──────────────────
    0      solar_output_mw         [0, 1000]
    1      battery_soc_farm        [0, 100] %
    2      battery_soc_factory_1   [0, 100] %
    3      battery_soc_factory_2   [0, 100] %
    4      battery_soc_factory_3   [0, 100] %
    5      grid_load_mw            [12000, 18000]
    6      factory_1_load          [50, 200] MW
    7      factory_2_load          [50, 200] MW
    8      factory_3_load          [50, 200] MW
    9      cloud_forecast          [0, 100] %
    10     curtailment_pred        [0, 1] probability
    11     excess_pred             [0, 500] MW
    12     deficit_pred            [0, 1] probability
    13     grid_frequency          [49.9, 50.1] Hz
    14     hour_of_day             [0, 23]

    Action space  (7 dims, continuous)
    ────────────
    Index  Name                  Range           Meaning
    ─────  ──────────────────    ────────────    ──────────────────────
    0      battery_charge_mw     [-50, +50]      +ve = charge, -ve = discharge
    1      panel_tilt_deg        [-5, +2]        deviation from optimal angle
    2      inverter_throttle     [80, 100] %     output throttle
    3      factory_1_request_mw  [0, 50]         load increase request
    4      factory_2_request_mw  [0, 50]
    5      factory_3_request_mw  [0, 50]
    6      grid_import_mw        [-100, +100]    +ve = import, -ve = export

    Reward shaping  (per step)
    ──────────────
    +100   zero curtailment this step
    +50    battery SoC in healthy range 30–80 %
    +30    per factory that accepts the load increase request
    +20    grid frequency in tight band 49.95–50.05 Hz
    -100   grid frequency out of hard bounds (< 49.9 or > 50.1 Hz) [terminal]
    -50    solar energy wasted (curtailment occurred)
    -0.2   per MW curtailed (additional scaled penalty)
    -0.1   per MW deficit not covered

    Termination / truncation
    ────────────────────────
    terminated  : grid frequency leaves hard bounds [49.9, 50.1]
    truncated   : 24 steps (hours) completed
    """

    metadata = {"render_modes": ["human", "ansi"], "render_fps": 1}

    # ── Spaces ────────────────────────────────────────────────────────────────
    # All 15 state dims are normalised to [0, 1] before returning
    _OBS_DIMS    = 15
    _ACTION_DIMS = 7
    EPISODE_LENGTH = 24

    # Action bounds (raw engineering units)
    _ACT_LOW  = np.array([-50.0, -5.0,  80.0, 0.0, 0.0, 0.0, -100.0], dtype=np.float32)
    _ACT_HIGH = np.array([ 50.0,  2.0, 100.0, 50.0, 50.0, 50.0, 100.0], dtype=np.float32)

    def __init__(self, render_mode: str | None = None) -> None:
        super().__init__()

        self.render_mode = render_mode

        # Observation: 15 features, each normalised to [0, 1]
        self.observation_space = spaces.Box(
            low=0.0, high=1.0, shape=(self._OBS_DIMS,), dtype=np.float32
        )
        # Actions: 7 continuous values in engineering units
        self.action_space = spaces.Box(
            low=self._ACT_LOW, high=self._ACT_HIGH, dtype=np.float32
        )

        # Internal state — populated by reset()
        self._state: dict[str, float] = {}
        self._hour:          int   = 0
        self._step_count:    int   = 0
        self._episode_reward: float = 0.0

    # ── Gymnasium API ─────────────────────────────────────────────────────────

    def reset(
        self,
        *,
        seed:    int | None = None,
        options: dict | None = None,
    ) -> tuple[np.ndarray, dict]:
        """
        Reset to the start of a new episode.
        Starts at a random hour so the agent sees diverse conditions.
        """
        super().reset(seed=seed)

        # Random starting hour for diversity across training episodes
        self._hour        = int(self.np_random.integers(0, 24))
        self._step_count  = 0
        self._episode_reward = 0.0

        # Initialise raw state
        base_solar   = self._solar_from_hour(self._hour)
        cloud_init   = float(self.np_random.uniform(0.0, 40.0))
        solar_init   = base_solar * (1.0 - cloud_init / 200.0)   # partial cloud cover

        self._state = {
            "solar_output_mw":      float(np.clip(solar_init, 0.0, 1000.0)),
            "battery_soc_farm":     float(self.np_random.uniform(40.0, 60.0)),
            "battery_soc_factory_1": float(self.np_random.uniform(40.0, 60.0)),
            "battery_soc_factory_2": float(self.np_random.uniform(40.0, 60.0)),
            "battery_soc_factory_3": float(self.np_random.uniform(40.0, 60.0)),
            "grid_load_mw":         self._grid_load_from_hour(self._hour),
            "factory_1_load":       float(self.np_random.uniform(100.0, 140.0)),
            "factory_2_load":       float(self.np_random.uniform(60.0,  90.0)),
            "factory_3_load":       float(self.np_random.uniform(140.0, 160.0)),
            "cloud_forecast":       cloud_init,
            "curtailment_pred":     0.0,
            "excess_pred":          0.0,
            "deficit_pred":         0.0,
            "grid_frequency":       50.0,
            "hour_of_day":          float(self._hour),
        }
        self._update_predictions()

        if self.render_mode == "human":
            self.render()

        return self._get_obs(), self._get_info()

    def step(
        self, action: np.ndarray
    ) -> tuple[np.ndarray, float, bool, bool, dict]:
        """
        Apply control action and advance the simulation by one hour.

        Returns
        -------
        observation, reward, terminated, truncated, info
        """
        # ── 0. Clip action to valid bounds ────────────────────────────────────
        action = np.clip(action, self._ACT_LOW, self._ACT_HIGH)
        battery_charge = float(action[0])   # MW, +ve = charge
        panel_tilt     = float(action[1])   # °  from optimal
        throttle       = float(action[2])   # %
        f1_req         = float(action[3])   # MW request to factory 1
        f2_req         = float(action[4])   # MW request to factory 2
        f3_req         = float(action[5])   # MW request to factory 3
        grid_import    = float(action[6])   # MW, +ve = import

        reward = 0.0

        # ── 1. Solar output ───────────────────────────────────────────────────
        # Panel tilt deviation reduces yield by 2 % per degree
        tilt_loss = 0.02 * abs(panel_tilt)
        base_solar = self._solar_from_hour(self._hour)
        solar = base_solar * (1.0 - tilt_loss) * (throttle / 100.0)

        # ── 2. Stochastic cloud event (10 % chance, -30 % solar output) ───────
        cloud_event = bool(self.np_random.random() < 0.10)
        if cloud_event:
            solar *= 0.70
            self._state["cloud_forecast"] = min(
                100.0, self._state["cloud_forecast"] + 30.0
            )
        else:
            # Clouds gradually clear
            self._state["cloud_forecast"] = max(
                0.0, self._state["cloud_forecast"] - 5.0
            )
        solar = float(np.clip(solar, 0.0, 1000.0))
        self._state["solar_output_mw"] = solar

        # ── 3. Farm battery SoC update ────────────────────────────────────────
        # 1 MW charge for 1 hour into 500 MWh battery → +0.2 % SoC
        farm_soc_delta = battery_charge / FARM_BATTERY_MWH * 100.0
        self._state["battery_soc_farm"] = float(
            np.clip(self._state["battery_soc_farm"] + farm_soc_delta, 0.0, 100.0)
        )

        # ── 4. Factory load requests (70 % acceptance) ────────────────────────
        factories_accepted = 0
        factory_requests = [
            ("factory_1_load", f1_req, "battery_soc_factory_1"),
            ("factory_2_load", f2_req, "battery_soc_factory_2"),
            ("factory_3_load", f3_req, "battery_soc_factory_3"),
        ]
        for load_key, req, soc_key in factory_requests:
            if float(self.np_random.random()) < 0.70:
                # Factory accepts — load increases, factory battery used
                self._state[load_key] = float(
                    np.clip(self._state[load_key] + req, 50.0, 200.0)
                )
                # Factory battery SoC decreases slightly (load draws from it)
                soc_draw = req / FACTORY_BATTERY_MWH * 100.0
                self._state[soc_key] = float(
                    np.clip(self._state[soc_key] - soc_draw, 0.0, 100.0)
                )
                reward += 30.0
                factories_accepted += 1

        # ── 5. Grid supply-demand and frequency ───────────────────────────────
        # Battery discharging (battery_charge < 0) adds to supply
        battery_supply = max(0.0, -battery_charge)
        battery_demand = max(0.0,  battery_charge)

        total_supply = (
            solar
            + THERMAL_MW
            + grid_import
            + battery_supply
        )
        total_demand = (
            self._state["grid_load_mw"]
            + self._state["factory_1_load"]
            + self._state["factory_2_load"]
            + self._state["factory_3_load"]
            + battery_demand
        )
        imbalance = total_supply - total_demand   # positive = surplus

        # Simplified droop control: 0.1 Hz per 1000 MW imbalance
        freq = float(np.clip(
            50.0 + imbalance * FREQ_DROOP_HZ_PER_MW, 49.8, 50.2
        ))
        self._state["grid_frequency"] = freq

        # ── 6. Curtailment and deficit ────────────────────────────────────────
        # How much headroom remains before the grid hits 15 GW?
        non_solar_demand = (
            self._state["grid_load_mw"]
            + self._state["factory_1_load"]
            + self._state["factory_2_load"]
            + self._state["factory_3_load"]
        )
        available_headroom = GRID_CAPACITY_MW - non_solar_demand
        excess_solar_mw    = max(0.0, solar - available_headroom)
        deficit_mw         = max(0.0, total_demand - total_supply)

        # ── 7. Reward computation ─────────────────────────────────────────────
        if excess_solar_mw == 0.0:
            reward += 100.0                          # zero curtailment bonus
        else:
            reward -= 50.0                           # curtailment penalty
            reward -= 0.20 * excess_solar_mw         # scaled MW penalty

        if 30.0 <= self._state["battery_soc_farm"] <= 80.0:
            reward += 50.0                           # healthy battery range

        if 49.95 <= freq <= 50.05:
            reward += 20.0                           # tight frequency band bonus
        elif freq < 49.90 or freq > 50.10:
            reward -= 100.0                          # hard frequency violation

        if deficit_mw > 0.0:
            reward -= 0.10 * deficit_mw              # deficit penalty per MW

        # ── 8. Advance simulation time ────────────────────────────────────────
        self._step_count     += 1
        self._hour            = (self._hour + 1) % 24
        self._state["hour_of_day"] = float(self._hour)
        self._state["grid_load_mw"] = self._grid_load_from_hour(self._hour)

        # Gradually recharge factory batteries over time (1 % per step)
        for soc_key in (
            "battery_soc_factory_1",
            "battery_soc_factory_2",
            "battery_soc_factory_3",
        ):
            self._state[soc_key] = float(
                np.clip(self._state[soc_key] + 1.0, 0.0, 100.0)
            )

        self._update_predictions()

        # ── 9. Termination / truncation ────────────────────────────────────────
        terminated = bool(freq < 49.90 or freq > 50.10)
        truncated  = bool(self._step_count >= self.EPISODE_LENGTH)

        self._episode_reward += reward
        obs  = self._get_obs()
        info = self._get_info()
        info.update({
            "excess_solar_mw":    excess_solar_mw,
            "deficit_mw":         deficit_mw,
            "factories_accepted": factories_accepted,
            "cloud_event":        cloud_event,
            "imbalance_mw":       imbalance,
        })

        if self.render_mode == "human":
            self.render()

        return obs, reward, terminated, truncated, info

    def render(self) -> str | None:
        text = self._render_text()
        if self.render_mode == "human":
            print(text)
            return None
        return text   # "ansi" mode returns the string

    def close(self) -> None:
        pass   # nothing to release

    # ── Internal helpers ──────────────────────────────────────────────────────

    def _get_obs(self) -> np.ndarray:
        """Return a normalised [0, 1] observation vector (shape 15,)."""
        s = self._state
        obs = np.array([
            s["solar_output_mw"]      / 1000.0,
            s["battery_soc_farm"]     / 100.0,
            s["battery_soc_factory_1"] / 100.0,
            s["battery_soc_factory_2"] / 100.0,
            s["battery_soc_factory_3"] / 100.0,
            (s["grid_load_mw"]   - 12_000.0) / 6_000.0,
            (s["factory_1_load"] -     50.0) / 150.0,
            (s["factory_2_load"] -     50.0) / 150.0,
            (s["factory_3_load"] -     50.0) / 150.0,
            s["cloud_forecast"]       / 100.0,
            s["curtailment_pred"],
            s["excess_pred"]          / 500.0,
            s["deficit_pred"],
            (s["grid_frequency"] - 49.9) / 0.2,
            s["hour_of_day"]          / 23.0,
        ], dtype=np.float32)
        return np.clip(obs, 0.0, 1.0)

    def _get_info(self) -> dict[str, Any]:
        return {
            "step":            self._step_count,
            "hour":            self._hour,
            "episode_reward":  self._episode_reward,
            "solar_mw":        self._state["solar_output_mw"],
            "grid_freq":       self._state["grid_frequency"],
            "battery_soc_farm": self._state["battery_soc_farm"],
            "curtailment_pred": self._state["curtailment_pred"],
            "excess_pred":     self._state["excess_pred"],
        }

    def _solar_from_hour(self, hour: int) -> float:
        """Idealised irradiance curve: peaks at noon, zero at night."""
        if hour < SOLAR_FIRST_HOUR or hour > SOLAR_LAST_HOUR:
            return 0.0
        return SOLAR_PEAK_MW * float(
            np.sin(np.pi * (hour - SOLAR_FIRST_HOUR) / (SOLAR_LAST_HOUR - SOLAR_FIRST_HOUR))
        )

    def _grid_load_from_hour(self, hour: int) -> float:
        """Tamil Nadu grid demand pattern with evening peak and small noise."""
        base    = 14_000.0
        daily   = 2_000.0 * float(np.sin((hour - 18) * np.pi / 12))
        noise   = float(self.np_random.uniform(-200.0, 200.0))
        return float(np.clip(base + daily + noise, 12_000.0, 18_000.0))

    def _update_predictions(self) -> None:
        """
        Compute what the LSTM would forecast given current state.
        Used to fill the prediction fields in the observation vector.
        """
        s = self._state
        non_solar_demand = (
            s["grid_load_mw"]
            + s["factory_1_load"]
            + s["factory_2_load"]
            + s["factory_3_load"]
        )
        headroom    = GRID_CAPACITY_MW - non_solar_demand
        excess      = max(0.0, s["solar_output_mw"] - headroom)
        total_supply = s["solar_output_mw"] + THERMAL_MW
        deficit     = max(0.0, non_solar_demand - total_supply)

        s["curtailment_pred"] = float(np.clip(excess / 200.0, 0.0, 1.0))
        s["excess_pred"]      = float(np.clip(excess, 0.0, 500.0))
        s["deficit_pred"]     = float(np.clip(deficit / 500.0, 0.0, 1.0))

    def _render_text(self) -> str:
        s   = self._state
        filled = int(s["solar_output_mw"] / 50)
        bar = "#" * filled + "-" * (20 - filled)
        sep = "=" * 59
        return (
            f"\n  +-- SolarGridEnv  Hour {self._hour:02d}:00  "
            f"Step {self._step_count}/{self.EPISODE_LENGTH} ----------+\n"
            f"  | Solar   : {s['solar_output_mw']:6.1f} MW  [{bar}]\n"
            f"  | Grid    : {s['grid_load_mw']:7.0f} MW   Freq : {s['grid_frequency']:.4f} Hz\n"
            f"  | Batt    : {s['battery_soc_farm']:5.1f} %        Cloud: {s['cloud_forecast']:.0f} %\n"
            f"  | Curtail : {s['curtailment_pred']:.3f}  Excess: {s['excess_pred']:.1f} MW\n"
            f"  | F1={s['factory_1_load']:.0f}MW  "
            f"F2={s['factory_2_load']:.0f}MW  "
            f"F3={s['factory_3_load']:.0f}MW\n"
            f"  +{sep}+"
        )


# ─────────────────────────────────────────────────────────────────────────────
# HELPER: DummyVecEnv factory
# ─────────────────────────────────────────────────────────────────────────────

def make_solar_env(render_mode: str | None = None):
    """
    Returns a zero-argument callable that creates a SolarGridEnv instance.
    Pass to DummyVecEnv / SubprocVecEnv:

        env = DummyVecEnv([make_solar_env()])
    """
    def _init():
        return SolarGridEnv(render_mode=render_mode)
    return _init


# ─────────────────────────────────────────────────────────────────────────────
# CLASS 2: PPOController  (inference wrapper for the backend API)
# ─────────────────────────────────────────────────────────────────────────────

class PPOController:
    """
    Production inference wrapper around a trained PPO checkpoint.

    Loads the saved SB3 model and exposes a high-level predict() method
    that accepts raw state values and returns named action recommendations.

    Parameters
    ----------
    model_path : path to the saved rl_agent_trained.zip file
    """

    # Human-readable names for the 7 action dimensions
    ACTION_NAMES = [
        "battery_charge_mw",
        "panel_tilt_deg",
        "inverter_throttle_pct",
        "factory_1_request_mw",
        "factory_2_request_mw",
        "factory_3_request_mw",
        "grid_import_mw",
    ]

    def __init__(self, model_path: str | Path) -> None:
        from stable_baselines3 import PPO   # lazy import — not needed at env train time
        self._model = PPO.load(str(model_path))
        self._env   = SolarGridEnv()        # used only for obs normalisation helpers

    def predict(
        self,
        state: dict[str, float],
        deterministic: bool = True,
    ) -> dict[str, float]:
        """
        Given a dict of raw state variable values, return a dict of
        recommended control actions.

        Parameters
        ----------
        state         : dict with the 15 state variable names and raw values
        deterministic : if True, return the mode of the policy distribution

        Returns
        -------
        dict mapping each action name to its recommended value
        """
        obs = self._dict_to_obs(state)
        action, _state = self._model.predict(obs, deterministic=deterministic)
        return {name: float(val) for name, val in zip(self.ACTION_NAMES, action)}

    def _dict_to_obs(self, state: dict[str, float]) -> np.ndarray:
        """Convert a raw-unit state dict to a normalised observation array."""
        return np.array([
            state.get("solar_output_mw",      0.0)  / 1000.0,
            state.get("battery_soc_farm",     50.0) / 100.0,
            state.get("battery_soc_factory_1", 50.0) / 100.0,
            state.get("battery_soc_factory_2", 50.0) / 100.0,
            state.get("battery_soc_factory_3", 50.0) / 100.0,
            (state.get("grid_load_mw",   14000.0) - 12_000.0) / 6_000.0,
            (state.get("factory_1_load",   120.0) -     50.0) / 150.0,
            (state.get("factory_2_load",    80.0) -     50.0) / 150.0,
            (state.get("factory_3_load",   150.0) -     50.0) / 150.0,
            state.get("cloud_forecast",    0.0)  / 100.0,
            state.get("curtailment_pred",  0.0),
            state.get("excess_pred",       0.0)  / 500.0,
            state.get("deficit_pred",      0.0),
            (state.get("grid_frequency", 50.0) - 49.9) / 0.2,
            state.get("hour_of_day",       0.0)  / 23.0,
        ], dtype=np.float32)
