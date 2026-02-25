"""
Battery Simulator
─────────────────
Physics-based battery model with realistic charge/discharge curves,
temperature effects, capacity degradation, and safety limits.

Supported chemistry
-------------------
LFP  (Lithium Iron Phosphate) — default, thermally stable, long cycle life
NMC  (Nickel Manganese Cobalt) — higher energy density, shorter cycle life

Usage
-----
    from backend.app.simulators.battery import Battery

    batt = Battery(capacity_mwh=50, max_charge_rate_mw=25,
                   max_discharge_rate_mw=25)

    charged    = batt.charge(10.0)      # try to store 10 MWh
    discharged = batt.discharge(5.0)    # try to deliver 5 MWh
    batt.update(dt=1.0)                 # advance 1 hour (self-discharge, cooling)
    state = batt.get_state()
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


# ─────────────────────────────────────────────────────────────────────────────
# Chemistry parameter sets
# ─────────────────────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class _ChemistryParams:
    charge_efficiency: float        # fraction of input energy stored
    discharge_efficiency: float     # fraction of stored energy delivered
    self_discharge_per_day: float   # % SoC lost per day at rest
    min_soc: float                  # % — deep discharge limit
    trickle_start_soc: float        # % — SoC where charging slows
    optimal_temp_low: float         # °C
    optimal_temp_high: float        # °C
    max_temp: float                 # °C — hard limit
    degradation_per_cycle: float    # % health lost per full equivalent cycle
    temp_degradation_factor: float  # extra degradation per °C above optimal_high


_CHEMISTRY: dict[str, _ChemistryParams] = {
    "LFP": _ChemistryParams(
        charge_efficiency      = 0.95,
        discharge_efficiency   = 0.95,
        self_discharge_per_day = 0.10,   # % per day
        min_soc                = 20.0,
        trickle_start_soc      = 80.0,
        optimal_temp_low       = 20.0,
        optimal_temp_high      = 30.0,
        max_temp               = 55.0,
        degradation_per_cycle  = 0.001,  # % per full cycle (~100,000 cycle life)
        temp_degradation_factor= 0.05,   # 5 % extra per °C above optimal_high
    ),
    "NMC": _ChemistryParams(
        charge_efficiency      = 0.97,
        discharge_efficiency   = 0.97,
        self_discharge_per_day = 0.20,
        min_soc                = 15.0,
        trickle_start_soc      = 85.0,
        optimal_temp_low       = 15.0,
        optimal_temp_high      = 35.0,
        max_temp               = 45.0,
        degradation_per_cycle  = 0.005,  # % per full cycle (~20,000 cycle life)
        temp_degradation_factor= 0.10,
    ),
}


# ─────────────────────────────────────────────────────────────────────────────
# Battery
# ─────────────────────────────────────────────────────────────────────────────

class Battery:
    """
    Physics-based battery simulator.

    Parameters
    ----------
    capacity_mwh : float
        Nameplate energy capacity in MWh.
    max_charge_rate_mw : float
        Maximum charging power in MW.
    max_discharge_rate_mw : float
        Maximum discharging power in MW.
    initial_soc_percent : float
        Starting state-of-charge (default 50 %).
    chemistry : str
        Battery chemistry — "LFP" (default) or "NMC".
    ambient_temp_c : float
        Ambient temperature for thermal modelling (default 30 °C for TN).
    """

    def __init__(
        self,
        capacity_mwh: float,
        max_charge_rate_mw: float,
        max_discharge_rate_mw: float,
        initial_soc_percent: float = 50.0,
        chemistry: Literal["LFP", "NMC"] = "LFP",
        ambient_temp_c: float = 30.0,
    ) -> None:
        if chemistry not in _CHEMISTRY:
            raise ValueError(f"Unknown chemistry '{chemistry}'. Choose from {list(_CHEMISTRY)}")

        self.capacity_mwh         = float(capacity_mwh)
        self.max_charge_rate_mw   = float(max_charge_rate_mw)
        self.max_discharge_rate_mw= float(max_discharge_rate_mw)
        self.chemistry            = chemistry
        self.ambient_temp_c       = float(ambient_temp_c)
        self._p                   = _CHEMISTRY[chemistry]   # shorthand

        # ── State variables ───────────────────────────────────────────────
        self.soc_percent          = float(max(self._p.min_soc,
                                              min(100.0, initial_soc_percent)))
        self.current_power_mw     = 0.0     # + charging, − discharging
        self.temperature_c        = float(ambient_temp_c)
        self.cycle_count          = 0.0     # equivalent full cycles
        self.health_percent       = 100.0   # starts at 100 %, degrades with use

        # ── Energy throughput counters ────────────────────────────────────
        self.total_charged_mwh    = 0.0     # cumulative energy input
        self.total_discharged_mwh = 0.0     # cumulative energy output

    # ── Core operations ───────────────────────────────────────────────────────

    def charge(self, energy_mwh: float, dt: float = 1.0) -> float:
        """
        Attempt to charge the battery by drawing *energy_mwh* MWh from the source.

        Physics applied
        ---------------
        1. Power limit: energy_mwh / dt ≤ max_charge_rate_mw
        2. Trickle charge: rate tapers linearly from trickle_start_soc → 100 %
           (charging slows down when SoC is high to prevent overcharge damage)
        3. Temperature efficiency: degrades outside optimal range
        4. Capacity limit: can never store more than (100 % − SoC) × effective_cap
        5. Temperature update: heat generated = input energy × (1 − efficiency)

        Parameters
        ----------
        energy_mwh : float
            Energy requested from the source (input side, before efficiency loss).
        dt : float
            Time period in hours (used for power-limit enforcement).

        Returns
        -------
        float
            Actual energy drawn from source in MWh.
        """
        energy_mwh = max(0.0, float(energy_mwh))

        # 1. Power limit
        power_limit = self.max_charge_rate_mw * dt
        energy_mwh  = min(energy_mwh, power_limit)

        # 2. Trickle charge above trickle_start_soc
        if self.soc_percent > self._p.trickle_start_soc:
            headroom_pct   = 100.0 - self._p.trickle_start_soc   # e.g., 20
            progress       = (self.soc_percent - self._p.trickle_start_soc) / headroom_pct
            trickle_factor = 1.0 - progress * 0.80   # tapers from 100% to 20%
            energy_mwh    *= max(0.20, trickle_factor)

        # 3. Temperature efficiency
        temp_eff      = self._temp_efficiency()
        eff           = self._p.charge_efficiency * temp_eff

        # 4. Capacity limit
        effective_cap = self._effective_capacity_mwh()
        headroom_mwh  = (100.0 - self.soc_percent) / 100.0 * effective_cap

        # energy stored = energy_in × eff  ≤  headroom
        energy_in     = min(energy_mwh, headroom_mwh / max(eff, 1e-9))
        energy_stored = energy_in * eff

        # 5. Update SoC
        self.soc_percent = min(
            100.0,
            self.soc_percent + energy_stored / effective_cap * 100.0,
        )

        # 6. Temperature rise: heat = energy wasted in conversion
        self._add_heat(energy_in * (1.0 - eff))

        # 7. Safety clamp (overcharge guard)
        self.soc_percent = min(100.0, self.soc_percent)

        # Counters
        self.current_power_mw      = energy_in / max(dt, 1e-9)
        self.total_charged_mwh    += energy_in

        return energy_in   # energy drawn from source

    def discharge(self, energy_mwh: float, dt: float = 1.0) -> float:
        """
        Attempt to discharge the battery to deliver *energy_mwh* MWh to the load.

        Physics applied
        ---------------
        1. Power limit: energy_mwh / dt ≤ max_discharge_rate_mw
        2. Minimum SoC: cannot discharge below chemistry's min_soc floor
        3. Temperature efficiency: degrades outside optimal range
        4. Cycle count and health update

        Parameters
        ----------
        energy_mwh : float
            Energy requested by the load (output side, after efficiency).
        dt : float
            Time period in hours.

        Returns
        -------
        float
            Actual energy delivered to load in MWh.
        """
        energy_mwh = max(0.0, float(energy_mwh))

        # 1. Power limit
        power_limit = self.max_discharge_rate_mw * dt
        energy_mwh  = min(energy_mwh, power_limit)

        # 2. Temperature efficiency
        temp_eff = self._temp_efficiency()
        eff      = self._p.discharge_efficiency * temp_eff

        # 3. SoC limit — cannot go below min_soc
        effective_cap    = self._effective_capacity_mwh()
        usable_soc_pct   = max(0.0, self.soc_percent - self._p.min_soc)
        usable_mwh       = usable_soc_pct / 100.0 * effective_cap

        # energy_stored consumed → energy_out = energy_stored × eff
        # energy_stored = energy_out / eff
        energy_out     = min(energy_mwh, usable_mwh * eff)
        energy_consumed = energy_out / max(eff, 1e-9)   # removed from battery

        # 4. Update SoC
        self.soc_percent = max(
            self._p.min_soc,
            self.soc_percent - energy_consumed / effective_cap * 100.0,
        )

        # 5. Temperature rise
        self._add_heat(energy_consumed * (1.0 - eff))

        # 6. Cycle counting and health degradation
        cycle_fraction = energy_consumed / effective_cap   # fraction of full cycle
        self.cycle_count += cycle_fraction

        # Degradation accelerates at high temperature
        extra = max(0.0, self.temperature_c - self._p.optimal_temp_high)
        temp_deg_factor = 1.0 + extra * self._p.temp_degradation_factor
        self.health_percent = max(
            0.0,
            self.health_percent - self._p.degradation_per_cycle * cycle_fraction * temp_deg_factor,
        )

        # Counters
        self.current_power_mw       = -(energy_out / max(dt, 1e-9))
        self.total_discharged_mwh  += energy_out

        return energy_out   # energy delivered to load

    def update(self, dt: float = 1.0) -> None:
        """
        Advance battery state by *dt* hours (idle physics).

        Steps
        -----
        1. Self-discharge: small SoC loss at rest.
        2. Ambient cooling: temperature decays toward ambient.
        3. Automatic cooling if overheated (> max_temp).

        Call this every simulation hour even when not charging/discharging.
        """
        # 1. Self-discharge  (% per day → per hour)
        self_discharge_per_hour = self._p.self_discharge_per_day / 24.0
        soc_loss = self.soc_percent * self_discharge_per_hour / 100.0 * dt
        self.soc_percent = max(self._p.min_soc, self.soc_percent - soc_loss)

        # 2. Ambient cooling  (Newton's law of cooling)
        cooling_rate = 0.10   # fraction of temp-diff removed per hour
        delta_cool   = (self.temperature_c - self.ambient_temp_c) * cooling_rate * dt
        self.temperature_c -= delta_cool

        # 3. Safety: automatic cooling / throttle if overheated
        if self.temperature_c > self._p.max_temp:
            self.temperature_c = self._p.max_temp
            # In a real system this would trigger a BMS alarm and charge halt.

        # 4. Clamp temp to physical range
        self.temperature_c = max(-10.0, self.temperature_c)

        # Reset current power (no ongoing charge/discharge during idle update)
        self.current_power_mw = 0.0

    # ── Query methods ─────────────────────────────────────────────────────────

    def get_available_capacity(self) -> float:
        """
        MWh that can still be stored (charge headroom).

        Accounts for health degradation and current SoC.
        """
        effective_cap = self._effective_capacity_mwh()
        return (100.0 - self.soc_percent) / 100.0 * effective_cap

    def get_available_energy(self) -> float:
        """
        MWh that can be delivered to a load (discharge headroom).

        Accounts for health degradation, minimum SoC reserve, and discharge
        efficiency (returns what the *load* will actually receive).
        """
        effective_cap  = self._effective_capacity_mwh()
        usable_soc_pct = max(0.0, self.soc_percent - self._p.min_soc)
        usable_mwh     = usable_soc_pct / 100.0 * effective_cap
        return usable_mwh * self._p.discharge_efficiency

    def get_state(self) -> dict:
        """Return a complete snapshot of the battery state."""
        rt_efficiency = self._p.charge_efficiency * self._p.discharge_efficiency
        return {
            # Identity
            "chemistry":               self.chemistry,
            "capacity_mwh":            self.capacity_mwh,
            "effective_capacity_mwh":  round(self._effective_capacity_mwh(), 3),
            # Current state
            "soc_percent":             round(self.soc_percent, 2),
            "current_power_mw":        round(self.current_power_mw, 3),
            "temperature_c":           round(self.temperature_c, 1),
            "health_percent":          round(self.health_percent, 4),
            "cycle_count":             round(self.cycle_count, 3),
            # Capacity queries
            "available_capacity_mwh":  round(self.get_available_capacity(), 3),
            "available_energy_mwh":    round(self.get_available_energy(), 3),
            # Efficiency
            "charge_efficiency":       self._p.charge_efficiency,
            "discharge_efficiency":    self._p.discharge_efficiency,
            "roundtrip_efficiency":    round(rt_efficiency, 4),
            "temp_efficiency_factor":  round(self._temp_efficiency(), 4),
            # Limits
            "max_charge_rate_mw":      self.max_charge_rate_mw,
            "max_discharge_rate_mw":   self.max_discharge_rate_mw,
            "min_soc_percent":         self._p.min_soc,
            "max_temp_c":              self._p.max_temp,
            # Cumulative
            "total_charged_mwh":       round(self.total_charged_mwh, 3),
            "total_discharged_mwh":    round(self.total_discharged_mwh, 3),
        }

    # ── Private helpers ───────────────────────────────────────────────────────

    def _effective_capacity_mwh(self) -> float:
        """
        Nameplate capacity reduced by health degradation.

        A battery at 90 % health can only store 90 % of its original capacity.
        """
        return self.capacity_mwh * self.health_percent / 100.0

    def _temp_efficiency(self) -> float:
        """
        Temperature derating factor for both charge and discharge.

        Returns 1.0 within optimal range; degrades outside it.
        Piecewise linear: −2 % per °C outside optimal band, floor at 0.70.
        """
        t = self.temperature_c
        low  = self._p.optimal_temp_low
        high = self._p.optimal_temp_high

        if low <= t <= high:
            return 1.0
        elif t < low:
            return max(0.70, 1.0 - (low - t) * 0.02)
        else:
            return max(0.70, 1.0 - (t - high) * 0.02)

    def _add_heat(self, energy_lost_mwh: float) -> None:
        """
        Raise battery temperature from conversion losses.

        Rule of thumb: 1 MWh of loss ≈ 2 °C rise (simplified thermal model).
        """
        self.temperature_c = min(
            self._p.max_temp,
            self.temperature_c + energy_lost_mwh * 2.0,
        )
