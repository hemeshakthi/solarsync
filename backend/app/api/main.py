"""
SolarSync Backend API
─────────────────────
FastAPI server connecting all simulation components with REST + WebSocket APIs.

Run
---
    uvicorn backend.app.api.main:app --reload --host 0.0.0.0 --port 8000

Endpoints
---------
    GET  /                  — Health check
    POST /api/start         — Start/resume simulation
    POST /api/pause         — Pause simulation
    GET  /api/state         — Full system snapshot
    GET  /api/predictions   — LSTM curtailment predictions
    GET  /api/notifications — Recent event notifications
    GET  /api/history       — Historical data for charts
    POST /api/control       — Manual override controls
    POST /api/reset         — Reset to 6 AM
    WS   /ws                — Real-time state stream (1 Hz)
"""

from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import numpy as np
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ── Simulators ────────────────────────────────────────────────────────────────
from backend.app.simulators.solar_farm import SolarFarm
from backend.app.simulators.factory import (
    ColdStorageFactory,
    DairyFactory,
    TextileFactory,
)
from backend.app.simulators.weather import WeatherSimulator
from backend.app.simulators.grid import TANGEDCOGrid

# ── LSTM model (optional — graceful if not trained yet) ───────────────────────
try:
    from backend.app.models.lstm_predictor import load_model_from_checkpoint
    _LSTM_AVAILABLE = True
except ImportError:
    _LSTM_AVAILABLE = False

# ── RL agent (optional — graceful if not trained yet) ─────────────────────────
try:
    from stable_baselines3 import PPO as _PPO
    _PPO_AVAILABLE = True
except ImportError:
    _PPO_AVAILABLE = False

# ─────────────────────────────────────────────────────────────────────────────
# Configuration
# ─────────────────────────────────────────────────────────────────────────────

LSTM_MODEL_PATH   = Path("data/models/lstm_best.pth")
RL_MODEL_PATH     = Path("data/models/rl_agent_trained.zip")

# Simulation speed: 1/60 = 1 simulation minute per real second (60× real-time)
# Set to 1/3600 for true real-time (very slow for demos)
TIME_STEP_HOURS   = 1.0 / 60.0

MAX_HISTORY       = 7_200    # 2 hours of 1 Hz snapshots
MAX_NOTIFICATIONS = 100

logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")
log = logging.getLogger("solarsync")


# ─────────────────────────────────────────────────────────────────────────────
# JSON serialisation helper (handles numpy types)
# ─────────────────────────────────────────────────────────────────────────────

def _json_serial(obj: Any) -> Any:
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.floating):
        return float(obj)
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    if isinstance(obj, datetime):
        return obj.isoformat()
    raise TypeError(f"Object of type {type(obj)} is not JSON serialisable")


# ─────────────────────────────────────────────────────────────────────────────
# WebSocket connection manager
# ─────────────────────────────────────────────────────────────────────────────

class ConnectionManager:
    """Thread-safe set of active WebSocket connections."""

    def __init__(self) -> None:
        self.active: set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.add(ws)
        log.info(f"WS connected  total={len(self.active)}")

    def disconnect(self, ws: WebSocket) -> None:
        self.active.discard(ws)
        log.info(f"WS disconnected  total={len(self.active)}")

    async def broadcast(self, data: dict) -> None:
        if not self.active:
            return
        message = json.dumps(data, default=_json_serial)
        dead: set[WebSocket] = set()
        for ws in list(self.active):
            try:
                await ws.send_text(message)
            except Exception:
                dead.add(ws)
        self.active -= dead


# ─────────────────────────────────────────────────────────────────────────────
# Global simulation state
# ─────────────────────────────────────────────────────────────────────────────

class SimulationState:
    """
    Central container for all simulation components.

    Holds simulators, loaded ML models, and runtime statistics.
    """

    def __init__(self) -> None:
        self._init_simulators()

        # ML models
        self.lstm_model: Any = None
        self.rl_agent: Any   = None

        # Runtime
        self.running              = False
        self.time_elapsed_hours   = 6.0          # start at 6 AM
        self.notifications: list[dict] = []
        self.history: list[dict]       = []

        self.latest_predictions: dict = {
            "curtailment_prob": 0.0,
            "excess_mw":        0.0,
            "deficit_prob":     0.0,
            "drop_mw":          0.0,
            "confidence":       0.0,
        }

    # ── Initialisation ────────────────────────────────────────────────────────

    def _init_simulators(self) -> None:
        self.weather    = WeatherSimulator(cloud_seed=42)
        self.solar_farm = SolarFarm()
        self.factories  = [
            TextileFactory(battery=True),
            DairyFactory(battery=False),
            ColdStorageFactory(battery=True),
        ]
        self.grid = TANGEDCOGrid()

    def load_models(self) -> None:
        """Load LSTM and RL models if available. Non-fatal if missing."""
        # LSTM
        if _LSTM_AVAILABLE and LSTM_MODEL_PATH.exists():
            try:
                self.lstm_model = load_model_from_checkpoint(str(LSTM_MODEL_PATH))
                log.info(f"LSTM model loaded  ← {LSTM_MODEL_PATH}")
            except Exception as exc:
                log.warning(f"LSTM load failed: {exc}")
        else:
            log.info(f"LSTM model not found at {LSTM_MODEL_PATH}  (rule-based fallback active)")

        # RL agent
        if _PPO_AVAILABLE and RL_MODEL_PATH.exists():
            try:
                self.rl_agent = _PPO.load(str(RL_MODEL_PATH))
                log.info(f"RL agent loaded  ← {RL_MODEL_PATH}")
            except Exception as exc:
                log.warning(f"RL agent load failed: {exc}")
        else:
            log.info(f"RL agent not found at {RL_MODEL_PATH}  (rule-based control active)")

    def reset(self) -> None:
        """Reset simulation to 6 AM initial state."""
        self._init_simulators()
        self.time_elapsed_hours = 6.0
        self.notifications      = []
        self.history            = []
        self.running            = False
        self.latest_predictions = {
            "curtailment_prob": 0.0,
            "excess_mw":        0.0,
            "deficit_prob":     0.0,
            "drop_mw":          0.0,
            "confidence":       0.0,
        }

    # ── ML inference ──────────────────────────────────────────────────────────

    def get_lstm_prediction(self) -> dict:
        """
        Return curtailment risk prediction.

        Uses the LSTM model if loaded; falls back to a rule-based estimate
        derived from real-time supply-demand balance.
        """
        sf        = self.solar_farm
        g         = self.grid
        available = g.capacity_mw - g.current_load_mw
        excess    = sf.current_output_mw - available

        if self.lstm_model is not None:
            try:
                import torch
                # Simplified single-step feature vector (7 features, seq=1)
                hour      = self.time_elapsed_hours % 24
                features  = np.array([[
                    sf.current_output_mw / 1000.0,
                    sf.soc_percent / 100.0,
                    sf.irradiance_wm2 / 1000.0,
                    sf.cloud_cover_pct / 100.0,
                    (g.current_load_mw - 12_000) / 6_000,
                    (g.frequency_hz - 50.0) * 10.0,
                    hour / 24.0,
                ]], dtype=np.float32)
                # Shape (1, 1, 7) — batch=1, seq=1, features=7
                x = torch.tensor(features[np.newaxis], dtype=torch.float32)
                with torch.no_grad():
                    preds = self.lstm_model(x)
                curtail_prob = float(torch.sigmoid(preds["curtailment"]).item())
                excess_mw    = float(preds["excess_mw"].item())
                deficit_prob = float(torch.sigmoid(preds["deficit"]).item())
                drop_mw      = float(preds["drop_mw"].item())
                confidence   = 0.85
            except Exception as exc:
                log.debug(f"LSTM inference error: {exc}")
                curtail_prob = min(1.0, max(0.0, excess / 500.0)) if excess > 0 else 0.05
                excess_mw    = max(0.0, excess)
                deficit_prob = 0.1
                drop_mw      = 0.0
                confidence   = 0.60
        else:
            # Rule-based fallback
            curtail_prob = min(1.0, max(0.0, excess / 500.0)) if excess > 0 else 0.05
            excess_mw    = max(0.0, excess)
            deficit_prob = 0.1 if sf.current_output_mw > 50 else 0.3
            drop_mw      = 0.0
            confidence   = 0.60

        self.latest_predictions = {
            "curtailment_prob": round(curtail_prob, 3),
            "excess_mw":        round(excess_mw,    1),
            "deficit_prob":     round(deficit_prob,  3),
            "drop_mw":          round(drop_mw,       1),
            "confidence":       round(confidence,    2),
        }
        return self.latest_predictions

    # ── RL control ────────────────────────────────────────────────────────────

    def build_rl_observation(self) -> np.ndarray:
        """Construct 15-dim normalised observation vector for the RL agent."""
        sf  = self.solar_farm
        g   = self.grid
        fac = self.factories
        p   = self.latest_predictions

        obs = np.array([
            np.clip(sf.current_output_mw / 1_000.0,               0, 1),
            np.clip(sf.soc_percent        / 100.0,                 0, 1),
            0.6,   # factory battery 1 (placeholder)
            0.6,   # factory battery 2
            0.6,   # factory battery 3
            np.clip((g.current_load_mw - 12_000.0) / 6_000.0,     0, 1),
            np.clip((fac[0].current_load_mw - 50.0) / 150.0,      0, 1),
            np.clip((fac[1].current_load_mw - 50.0) / 150.0,      0, 1),
            np.clip((fac[2].current_load_mw - 50.0) / 150.0,      0, 1),
            np.clip(sf.cloud_cover_pct / 100.0,                    0, 1),
            np.clip(p["curtailment_prob"],                          0, 1),
            np.clip(p["excess_mw"] / 500.0,                        0, 1),
            np.clip(p["deficit_prob"],                              0, 1),
            np.clip((g.frequency_hz - 49.85) / 0.30,               0, 1),
            np.clip((self.time_elapsed_hours % 24) / 24.0,         0, 1),
        ], dtype=np.float32)
        return obs

    def apply_rl_action(self, action: np.ndarray, dt: float) -> None:
        """Translate 7-dim RL action into simulator commands."""
        battery_mw  = float(action[0]) * 50.0           # [-50, +50] MW
        panel_angle = float(action[1]) * 17.5 + 12.5    # [−5, +30] °
        throttle    = float(action[2]) * 10.0 + 90.0    # [80, 100] %

        self.solar_farm.set_panel_angle(panel_angle)
        self.solar_farm.set_inverter_throttle(throttle)

        if battery_mw > 0:
            self.solar_farm.charge_battery(battery_mw * dt, dt=dt)
        elif battery_mw < 0:
            self.solar_farm.discharge_battery(abs(battery_mw) * dt, dt=dt)

        # Factory solar offers (actions 3–5)
        for i, factory in enumerate(self.factories):
            offer_mw = float(action[3 + i]) * 50.0    # [0, 50] MW
            if offer_mw > 5.0:
                factory.accept_solar_offer(offer_mw, price_per_kwh=3.2)

    def apply_rule_based_control(self, dt: float) -> None:
        """
        Simple rule-based fallback when no RL agent is loaded.

        Logic
        -----
        - If solar excess > 100 MW: charge battery, offer factories
        - If solar deficit: discharge battery
        - Keep inverter at 100 %
        """
        sf        = self.solar_farm
        g         = self.grid
        available = g.capacity_mw - g.current_load_mw
        excess    = sf.current_output_mw - available

        if excess > 100:
            # Try to absorb excess: charge battery
            self.solar_farm.charge_battery(min(25.0, excess * 0.3) * dt, dt=dt)
            # Offer to factories
            for factory in self.factories:
                factory.accept_solar_offer(
                    mw_offered=min(20.0, excess / 3),
                    price_per_kwh=3.0,
                )
        elif excess < -50 and sf.soc_percent > 30:
            # Discharge battery to help supply
            self.solar_farm.discharge_battery(min(15.0, abs(excess) * 0.2) * dt, dt=dt)

    # ── Notifications ─────────────────────────────────────────────────────────

    def add_notification(
        self, event_type: str, message: str, severity: str = "info"
    ) -> dict:
        notif = {
            "id":              len(self.notifications) + 1,
            "type":            event_type,
            "message":         message,
            "severity":        severity,
            "timestamp":       datetime.now().isoformat(),
            "simulation_hour": round(self.time_elapsed_hours % 24, 2),
        }
        self.notifications.insert(0, notif)
        if len(self.notifications) > MAX_NOTIFICATIONS:
            self.notifications = self.notifications[:MAX_NOTIFICATIONS]
        return notif

    def check_and_notify(self) -> None:
        """Generate event notifications for anomalous conditions."""
        sf = self.solar_farm
        g  = self.grid

        needs_curtail, excess = g.check_curtailment_needed(sf.current_output_mw)
        if needs_curtail and excess > 50:
            self.add_notification(
                "curtailment",
                f"Curtailment required: {excess:.0f} MW excess. "
                f"Grid congestion {g.congestion_level:.1f}%",
                severity="warning",
            )

        if abs(g.frequency_hz - 50.0) > 0.10:
            self.add_notification(
                "frequency_deviation",
                f"Grid frequency deviation: {g.frequency_hz:.3f} Hz",
                severity="warning" if abs(g.frequency_hz - 50.0) > 0.15 else "info",
            )

        if sf.soc_percent < 20.0:
            self.add_notification(
                "battery_low",
                f"Farm battery critically low: {sf.soc_percent:.1f}% SoC",
                severity="critical",
            )

        if self.latest_predictions["curtailment_prob"] > 0.75:
            self.add_notification(
                "curtailment_risk",
                f"LSTM: High curtailment risk in next 30 min "
                f"({self.latest_predictions['curtailment_prob']*100:.0f}%)",
                severity="warning",
            )

    # ── State snapshot ────────────────────────────────────────────────────────

    def get_full_state(self) -> dict:
        """Complete JSON-serialisable system snapshot."""
        return {
            "time_elapsed_hours": round(self.time_elapsed_hours, 4),
            "simulation_hour":    round(self.time_elapsed_hours % 24, 2),
            "running":            self.running,
            "solar_farm":         self.solar_farm.get_state(),
            "factories":          [f.get_state() for f in self.factories],
            "grid":               self.grid.get_state(),
            "weather":            self.weather.get_state(),
            "predictions":        self.latest_predictions,
            "timestamp":          datetime.now().isoformat(),
        }


# ─────────────────────────────────────────────────────────────────────────────
# Background simulation loop
# ─────────────────────────────────────────────────────────────────────────────

async def _simulation_loop(state: SimulationState, manager: ConnectionManager) -> None:
    """
    Runs at 1 Hz. Each tick advances simulation by TIME_STEP_HOURS hours.

    Default: TIME_STEP_HOURS = 1/60 → 1 simulation minute per real second.
    """
    notify_counter = 0

    while True:
        await asyncio.sleep(1.0)

        if not state.running:
            continue

        dt = TIME_STEP_HOURS

        try:
            # 1. Update weather
            state.weather.update(dt=dt)

            # 2. Update solar farm (gets weather from WeatherSimulator)
            state.solar_farm.update(dt=dt)

            # 3. LSTM prediction
            state.get_lstm_prediction()

            # 4 + 5. Build RL observation and apply action
            obs = state.build_rl_observation()
            if state.rl_agent is not None:
                action, _ = state.rl_agent.predict(obs, deterministic=True)
                state.apply_rl_action(action, dt=dt)
            else:
                state.apply_rule_based_control(dt=dt)

            # 6. Update factories
            for factory in state.factories:
                factory.update(dt=dt)

            # 7. Update grid
            net_power = (
                state.solar_farm.current_output_mw - state.grid.current_load_mw
            )
            state.grid._last_net_power = net_power
            state.grid.update(dt=dt)

            # Issue curtailment if solar overwhelms grid
            needs_curtail, excess = state.grid.check_curtailment_needed(
                state.solar_farm.current_output_mw
            )
            if needs_curtail and excess > 20:
                state.grid.issue_curtailment_order(
                    target_mw=excess,
                    reason="Auto: solar exceeds grid capacity",
                    duration_hours=dt,
                )

            # 8. Notifications (throttled — every ~60 simulation seconds)
            notify_counter += 1
            if notify_counter >= 60:
                state.check_and_notify()
                notify_counter = 0

            # 9. History snapshot
            snapshot = state.get_full_state()
            state.history.append(snapshot)
            if len(state.history) > MAX_HISTORY:
                state.history = state.history[-MAX_HISTORY:]

            # 10. Advance time
            state.time_elapsed_hours += dt

            # Broadcast to WebSocket clients
            await manager.broadcast(snapshot)

        except Exception as exc:
            log.error(f"Simulation loop error: {exc}", exc_info=True)


# ─────────────────────────────────────────────────────────────────────────────
# App factory + lifespan
# ─────────────────────────────────────────────────────────────────────────────

_sim   = SimulationState()
_ws    = ConnectionManager()
_task: Optional[asyncio.Task] = None


@asynccontextmanager
async def _lifespan(app: FastAPI):
    global _task
    log.info("SolarSync API starting…")
    _sim.load_models()
    _task = asyncio.create_task(_simulation_loop(_sim, _ws))
    log.info("Background simulation loop started")
    yield
    _task.cancel()
    try:
        await _task
    except asyncio.CancelledError:
        pass
    log.info("SolarSync API stopped")


app = FastAPI(
    title="SolarSync API",
    version="1.0.0",
    description="Real-time solar curtailment management — Tamil Nadu",
    lifespan=_lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─────────────────────────────────────────────────────────────────────────────
# Pydantic request models
# ─────────────────────────────────────────────────────────────────────────────

class ControlRequest(BaseModel):
    action: str
    params: dict = {}


# ─────────────────────────────────────────────────────────────────────────────
# REST Endpoints
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/")
async def root():
    return {
        "status":    "online",
        "message":   "SolarSync API v1.0",
        "docs":      "/docs",
        "websocket": "ws://localhost:8000/ws",
    }


@app.post("/api/start")
async def start_simulation():
    """Start or resume the background simulation."""
    _sim.running = True
    log.info("Simulation started")
    return {
        "status":     "started",
        "time":       round(_sim.time_elapsed_hours, 2),
        "models": {
            "lstm":  _sim.lstm_model is not None,
            "rl":    _sim.rl_agent   is not None,
        },
    }


@app.post("/api/pause")
async def pause_simulation():
    """Pause the simulation without resetting state."""
    _sim.running = False
    return {"status": "paused", "time": round(_sim.time_elapsed_hours, 2)}


@app.get("/api/state")
async def get_state():
    """Return complete current system state."""
    try:
        return _sim.get_full_state()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/predictions")
async def get_predictions():
    """Return latest LSTM curtailment predictions."""
    try:
        return {
            **_sim.get_lstm_prediction(),
            "simulation_hour": round(_sim.time_elapsed_hours % 24, 2),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/notifications")
async def get_notifications():
    """Return the 50 most recent event notifications."""
    return {
        "notifications": _sim.notifications[:50],
        "total":         len(_sim.notifications),
    }


@app.get("/api/history")
async def get_history(hours: float = Query(default=2.0, ge=0.1, le=48.0)):
    """
    Return historical state snapshots for the last *hours* simulation hours.

    Each snapshot was recorded at 1 Hz; the number of entries depends on
    how long the simulation has been running.
    """
    try:
        # Each second = TIME_STEP_HOURS simulation hours
        # Entries for N simulation hours = N / TIME_STEP_HOURS real seconds
        n_entries = int(hours / TIME_STEP_HOURS)
        slice_    = _sim.history[-n_entries:] if n_entries < len(_sim.history) else _sim.history

        # Thin down to at most 500 points for chart performance
        step = max(1, len(slice_) // 500)
        thinned = slice_[::step]

        # Extract chart-friendly series
        chart = {
            "hours":          [s["simulation_hour"]              for s in thinned],
            "solar_mw":       [s["solar_farm"]["current_output_mw"] for s in thinned],
            "battery_soc":    [s["solar_farm"]["soc_percent"]       for s in thinned],
            "grid_load_mw":   [s["grid"]["current_load_mw"]         for s in thinned],
            "frequency_hz":   [s["grid"]["frequency_hz"]            for s in thinned],
            "curtailment_mw": [s["grid"]["active_curtailment_mw"]   for s in thinned],
            "irradiance":     [s["weather"]["irradiance_wm2"]       for s in thinned],
            "cloud_pct":      [s["weather"]["cloud_cover_pct"]      for s in thinned],
            "curtail_prob":   [s["predictions"]["curtailment_prob"] for s in thinned],
        }
        return {
            "hours_requested": hours,
            "n_snapshots":     len(thinned),
            "chart":           chart,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/control")
async def manual_control(request: ControlRequest):
    """
    Apply a manual override to the simulation.

    Supported actions
    -----------------
    panel_angle      — {"degrees": float}          set panel tilt
    inverter         — {"percent": float}           set inverter throttle
    battery_charge   — {"mw": float}               charge farm battery
    battery_discharge— {"mw": float}               discharge farm battery
    factory_offer    — {"index": int, "mw": float, "price": float}
    sldc_query       — {"pre_notification": bool, "solar_mw": float}
    speed            — {"multiplier": float}        change sim speed (1–3600)
    """
    try:
        action = request.action
        p      = request.params
        result: dict = {"action": action, "applied": p}

        if action == "panel_angle":
            actual = _sim.solar_farm.set_panel_angle(float(p.get("degrees", 15)))
            result["actual_degrees"] = actual

        elif action == "inverter":
            actual = _sim.solar_farm.set_inverter_throttle(float(p.get("percent", 100)))
            result["actual_percent"] = actual

        elif action == "battery_charge":
            mw     = float(p.get("mw", 10))
            actual = _sim.solar_farm.charge_battery(mw * TIME_STEP_HOURS, dt=TIME_STEP_HOURS)
            result["actual_mw"] = actual

        elif action == "battery_discharge":
            mw     = float(p.get("mw", 10))
            actual = _sim.solar_farm.discharge_battery(mw * TIME_STEP_HOURS, dt=TIME_STEP_HOURS)
            result["actual_mw"] = actual

        elif action == "factory_offer":
            idx     = int(p.get("index", 0))
            mw      = float(p.get("mw", 20))
            price   = float(p.get("price", 3.2))
            if idx < 0 or idx >= len(_sim.factories):
                raise HTTPException(status_code=400, detail=f"Factory index {idx} out of range")
            accepted = _sim.factories[idx].accept_solar_offer(mw, price_per_kwh=price)
            result["accepted"] = accepted

        elif action == "sldc_query":
            pre  = bool(p.get("pre_notification", True))
            smw  = float(p.get("solar_mw", _sim.solar_farm.current_output_mw))
            resp = _sim.grid.simulate_sldc_response(pre, solar_mw=smw)
            result["sldc_response"] = resp

        elif action == "manual_override":
            # Generic passthrough — just log it
            _sim.add_notification(
                "manual_override",
                f"Manual override applied: {p}",
                severity="info",
            )

        else:
            raise HTTPException(status_code=400, detail=f"Unknown action '{action}'")

        return {"status": "ok", **result}

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/reset")
async def reset_simulation():
    """Reset simulation to 6 AM initial state."""
    was_running = _sim.running
    _sim.reset()
    if was_running:
        _sim.running = True   # auto-restart
    log.info("Simulation reset to 6 AM")
    return {"status": "reset", "time": _sim.time_elapsed_hours}


# ─────────────────────────────────────────────────────────────────────────────
# WebSocket endpoint
# ─────────────────────────────────────────────────────────────────────────────

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """
    Real-time state stream.

    - Sends full state immediately on connection.
    - Continues receiving broadcast updates from the background loop (1 Hz).
    - Handles disconnection gracefully.
    """
    await _ws.connect(websocket)
    try:
        # Send current state immediately so the client doesn't wait up to 1s
        await websocket.send_text(
            json.dumps(_sim.get_full_state(), default=_json_serial)
        )
        # Keep alive — wait for client ping or disconnect
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        _ws.disconnect(websocket)
    except Exception:
        _ws.disconnect(websocket)
