"""
TANGEDCO Grid Simulator
───────────────────────
Simulates the Tamil Nadu Generation and Distribution Corporation (TANGEDCO)
transmission grid with realistic load patterns, frequency regulation,
congestion tracking, and curtailment order management.

Grid specifications
-------------------
- Transmission capacity : 15,000 MW
- Average demand        : 14,000 MW
- Frequency target      : 50.0 Hz ± 0.1 Hz (IEGC standard)
- Load curve            : Dual-peak (7–9 AM morning, 6–10 PM evening)
- Curtailment trigger   : Congestion > 95 %

Usage
-----
    from backend.app.simulators.grid import TANGEDCOGrid

    grid = TANGEDCOGrid()
    for hour in range(24):
        grid.update(dt=1.0)
        needs, excess = grid.check_curtailment_needed(solar_input_mw=700)
        if needs:
            order = grid.issue_curtailment_order(excess)
    state = grid.get_state()
"""

from __future__ import annotations

import math
import random
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Optional


# ─────────────────────────────────────────────────────────────────────────────
# Curtailment Order
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class CurtailmentOrder:
    """A single curtailment instruction issued by the SLDC."""
    order_id: str
    issued_at: datetime
    target_mw: float            # MW to be curtailed
    reason: str
    status: str = "active"      # "active" | "completed" | "cancelled"
    expires_at: Optional[datetime] = None

    def is_active(self) -> bool:
        return self.status == "active"

    def to_dict(self) -> dict:
        return {
            "order_id":   self.order_id,
            "issued_at":  self.issued_at.strftime("%Y-%m-%d %H:%M"),
            "target_mw":  round(self.target_mw, 1),
            "reason":     self.reason,
            "status":     self.status,
            "expires_at": self.expires_at.strftime("%H:%M") if self.expires_at else None,
        }


# ─────────────────────────────────────────────────────────────────────────────
# TANGEDCOGrid
# ─────────────────────────────────────────────────────────────────────────────

class TANGEDCOGrid:
    """
    TANGEDCO transmission grid simulator.

    Parameters
    ----------
    region : str
        Grid region name (default "Tamil Nadu").
    base_load_mw : float
        Average system demand in MW (default 14,000 MW).
    capacity_mw : float
        Transmission grid capacity in MW (default 15,000 MW).
    start_hour : float
        Simulation start hour (default 6.0 = 6 AM).
    """

    _CURTAILMENT_CONGESTION_THRESHOLD = 95.0    # % — trigger threshold
    _ORDER_DURATION_HOURS = 1.0                 # default curtailment window

    def __init__(
        self,
        region: str = "Tamil Nadu",
        base_load_mw: float = 14_000.0,
        capacity_mw: float = 15_000.0,
        start_hour: float = 6.0,
    ) -> None:
        self.region       = region
        self.base_load_mw = float(base_load_mw)
        self.capacity_mw  = float(capacity_mw)

        # ── State ─────────────────────────────────────────────────────────
        self._hour            = float(start_hour % 24)
        self._sim_time        = datetime.now().replace(
            hour=int(start_hour), minute=0, second=0, microsecond=0
        )
        self.current_load_mw  = self.calculate_load(self._hour)
        self.frequency_hz     = 50.0
        self.congestion_level = self.get_congestion_level()
        self.curtailment_orders: list[CurtailmentOrder] = []

        # ── Statistics ────────────────────────────────────────────────────
        self.total_curtailment_events = 0
        self.total_curtailed_mwh      = 0.0
        self._last_net_power          = 0.0     # MW — last supply-demand balance

    # ── Core simulation ───────────────────────────────────────────────────────

    def update(self, dt: float = 1.0) -> None:
        """
        Advance grid state by *dt* hours.

        Steps
        -----
        1. Advance simulation clock.
        2. Recalculate load for the new hour.
        3. Update frequency from last known net power.
        4. Recompute congestion level.
        5. Expire outdated curtailment orders.
        6. Auto-issue curtailment if congestion > 95 % (emergency trigger).
        """
        self._hour     = (self._hour + dt) % 24.0
        self._sim_time += timedelta(hours=dt)

        # Load update (smooth: 80 % new value, 20 % old — thermal inertia)
        new_load = self.calculate_load(self._hour)
        self.current_load_mw = 0.8 * new_load + 0.2 * self.current_load_mw

        # Frequency update from last net power (natural oscillation always present)
        self.update_frequency(self._last_net_power)

        # Congestion
        self.congestion_level = self.get_congestion_level()

        # Expire completed orders
        self._expire_orders()

        # Auto-curtailment if severely congested (emergency)
        if self.congestion_level >= self._CURTAILMENT_CONGESTION_THRESHOLD:
            excess = self.current_load_mw - (self.capacity_mw * 0.93)
            if excess > 0:
                self.issue_curtailment_order(
                    target_mw=excess,
                    reason="Auto: congestion > 95%",
                )

    def calculate_load(self, hour: float) -> float:
        """
        Expected grid load in MW for the given hour.

        Formula (spec)
        -------
        base = 12000 + 2000 × sin((hour − 18) × π / 12)

        Augmented with dual-peak Gaussian bumps:
        - Morning peak at 8 AM  (+1000 MW, σ=1.5 h)
        - Evening peak at 20:00 (+1500 MW, σ=2.0 h)  [India typical: TV, lights, AC]

        Random variation: ±500 MW

        Parameters
        ----------
        hour : float
            Hour of day (0–23, fractional supported).

        Returns
        -------
        float
            Expected load in MW, clamped to [10000, 15000].
        """
        # Spec base formula
        base = 12_000.0 + 2_000.0 * math.sin((hour - 18.0) * math.pi / 12.0)

        # Morning peak: 7–9 AM (factories starting, office AC, heating)
        morning = 1_000.0 * math.exp(-0.5 * ((hour - 8.0) / 1.5) ** 2)

        # Evening peak: 6–10 PM (residential lights, cooking, TV, street lighting)
        evening = 1_500.0 * math.exp(-0.5 * ((hour - 20.0) / 2.0) ** 2)

        # Random variation ±500 MW
        noise = random.gauss(0, 250)

        load = base + morning + evening + noise
        return float(max(10_000.0, min(self.capacity_mw, load)))

    def update_frequency(self, net_power_mw: float) -> float:
        """
        Calculate and update grid frequency from net power balance.

        Formula (spec)
        -------
        freq = 50.0 + (net_power / 10000) × 0.1

        A positive net_power means excess supply → frequency rises.
        A negative net_power means demand exceeds supply → frequency drops.

        Natural oscillation of ±0.02 Hz is always added.

        Parameters
        ----------
        net_power_mw : float
            Supply minus demand in MW (positive = surplus).

        Returns
        -------
        float
            Updated frequency in Hz.
        """
        self._last_net_power = float(net_power_mw)
        droop   = (net_power_mw / 10_000.0) * 0.1
        noise   = random.gauss(0, 0.01)         # natural oscillation ≈ ±0.02 Hz (2σ)
        raw_hz  = 50.0 + droop + noise
        self.frequency_hz = float(max(49.8, min(50.2, raw_hz)))
        return self.frequency_hz

    # ── Curtailment ───────────────────────────────────────────────────────────

    def check_curtailment_needed(
        self, solar_input_mw: float
    ) -> tuple[bool, float]:
        """
        Check whether the grid can absorb *solar_input_mw* MW of solar.

        Logic
        -----
        available_capacity = capacity_mw − current_load_mw
        If solar_input > available_capacity → curtailment required.

        Parameters
        ----------
        solar_input_mw : float
            Total solar generation attempting to inject into the grid.

        Returns
        -------
        (needs_curtailment, excess_mw)
            needs_curtailment : bool
            excess_mw         : float  (0 if no curtailment needed)
        """
        available_capacity = self.capacity_mw - self.current_load_mw
        excess = solar_input_mw - available_capacity
        if excess > 0:
            return True, round(excess, 2)
        return False, 0.0

    def issue_curtailment_order(
        self,
        target_mw: float,
        reason: str = "Grid congestion",
        duration_hours: float = _ORDER_DURATION_HOURS,
    ) -> CurtailmentOrder:
        """
        Issue a curtailment instruction and append to active orders list.

        Parameters
        ----------
        target_mw : float
            MW of solar generation to curtail.
        reason : str
            Human-readable reason for the curtailment.
        duration_hours : float
            How long the order remains active (default 1 hour).

        Returns
        -------
        CurtailmentOrder
            The newly created order.
        """
        order = CurtailmentOrder(
            order_id   = f"CUR-{uuid.uuid4().hex[:8].upper()}",
            issued_at  = self._sim_time,
            target_mw  = float(target_mw),
            reason     = reason,
            status     = "active",
            expires_at = self._sim_time + timedelta(hours=duration_hours),
        )
        self.curtailment_orders.append(order)
        self.total_curtailment_events += 1
        self.total_curtailed_mwh += target_mw * duration_hours
        return order

    def get_congestion_level(self) -> float:
        """
        Transmission congestion as a percentage of capacity.

        Returns
        -------
        float
            (current_load_mw / capacity_mw) × 100, clamped to [0, 100].
        """
        return float(min(100.0, (self.current_load_mw / self.capacity_mw) * 100.0))

    # ── SLDC response ─────────────────────────────────────────────────────────

    def simulate_sldc_response(
        self,
        pre_notification: bool,
        solar_mw: float = 0.0,
    ) -> dict:
        """
        Simulate TANGEDCO SLDC operator response to a solar dispatch request.

        Behaviour
        ---------
        - Pre-notification (scheduled solar ramp): 70 % approval probability.
        - Emergency (sudden excess): 90 % curtailment order probability.

        Parameters
        ----------
        pre_notification : bool
            True if the solar farm pre-notified SLDC ≥30 min ahead.
        solar_mw : float
            Amount of solar power being offered/injected (for context).

        Returns
        -------
        dict
            SLDC response with keys: approved, action, message, order_id.
        """
        if pre_notification:
            approved = random.random() < 0.70
            if approved:
                action  = "APPROVED"
                message = (
                    f"SLDC: Pre-notified solar dispatch of {solar_mw:.0f} MW approved. "
                    f"Proceed with scheduled injection. Grid load: {self.current_load_mw:.0f} MW, "
                    f"congestion: {self.congestion_level:.1f}%."
                )
                order_id = None
            else:
                action   = "DEFERRED"
                message  = (
                    f"SLDC: Pre-notified request deferred. Grid conditions unfavourable. "
                    f"Current congestion {self.congestion_level:.1f}%. Retry in 30 minutes."
                )
                order_id = None
        else:
            # Emergency — most likely curtailment
            curtail = random.random() < 0.90
            if curtail:
                excess   = max(solar_mw * 0.6, 50.0)
                order    = self.issue_curtailment_order(
                    target_mw=excess,
                    reason="SLDC emergency curtailment order",
                    duration_hours=0.5,
                )
                action   = "CURTAIL"
                message  = (
                    f"SLDC EMERGENCY: Curtailment order issued. "
                    f"Reduce generation by {excess:.0f} MW immediately. "
                    f"Order ID: {order.order_id}. Duration: 30 minutes."
                )
                order_id = order.order_id
                approved = False
            else:
                action   = "MONITOR"
                message  = (
                    f"SLDC: Monitoring situation. No curtailment yet. "
                    f"Maintain current output. Frequency: {self.frequency_hz:.3f} Hz."
                )
                order_id = None
                approved = True

        return {
            "approved":         approved if pre_notification else (action == "MONITOR"),
            "action":           action,
            "message":          message,
            "order_id":         order_id,
            "grid_frequency":   round(self.frequency_hz, 3),
            "congestion_pct":   round(self.congestion_level, 1),
            "pre_notification": pre_notification,
        }

    # ── State ─────────────────────────────────────────────────────────────────

    def get_state(self) -> dict:
        """Return a complete snapshot of the grid state."""
        active_orders = [o for o in self.curtailment_orders if o.is_active()]
        total_curtail_active = sum(o.target_mw for o in active_orders)

        return {
            # Identity
            "region":                    self.region,
            "capacity_mw":               self.capacity_mw,
            "base_load_mw":              self.base_load_mw,
            # Current state
            "current_hour":              round(self._hour, 2),
            "current_load_mw":           round(self.current_load_mw, 1),
            "frequency_hz":              round(self.frequency_hz, 4),
            "congestion_level_pct":      round(self.congestion_level, 2),
            "available_capacity_mw":     round(self.capacity_mw - self.current_load_mw, 1),
            # Curtailment
            "active_curtailment_orders": len(active_orders),
            "active_curtailment_mw":     round(total_curtail_active, 1),
            "total_curtailment_events":  self.total_curtailment_events,
            "total_curtailed_mwh":       round(self.total_curtailed_mwh, 2),
            "curtailment_orders":        [o.to_dict() for o in active_orders],
        }

    # ── Private helpers ───────────────────────────────────────────────────────

    def _expire_orders(self) -> None:
        """Mark curtailment orders whose expiry time has passed as completed."""
        for order in self.curtailment_orders:
            if (
                order.is_active()
                and order.expires_at is not None
                and self._sim_time >= order.expires_at
            ):
                order.status = "completed"
