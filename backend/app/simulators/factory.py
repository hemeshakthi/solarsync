"""
Factory Simulator
─────────────────
Three industrial factory types with flexible demand-response loads.

Classes
-------
FactoryBattery      — 1 MWh on-site battery (optional, per factory)
FlexibleLoad        — individual controllable load with thermal inertia
Factory             — abstract base class
TextileFactory      — 100 MW base, 47 MW flexible
DairyFactory        — 80 MW base,  46 MW flexible
ColdStorageFactory  — 150 MW base, 53 MW flexible

Usage
-----
    from backend.app.simulators.factory import TextileFactory

    factory  = TextileFactory(battery=True)
    accepted = factory.accept_solar_offer(mw_offered=15.0, price_per_kwh=4.0)
    factory.update(dt=1.0)
    state    = factory.get_state()
    savings  = factory.calculate_savings()
"""

from __future__ import annotations

import abc
import random
from dataclasses import dataclass, field
from typing import Optional


# ─────────────────────────────────────────────────────────────────────────────
# Factory Battery  (1 MWh on-site storage)
# ─────────────────────────────────────────────────────────────────────────────

class FactoryBattery:
    """
    Small on-site battery for a factory (1 MWh / 0.5 MW charge-discharge).

    Parameters
    ----------
    capacity_mwh : float
        Usable energy capacity (default 1.0 MWh).
    """

    def __init__(self, capacity_mwh: float = 1.0) -> None:
        self.capacity_mwh       = float(capacity_mwh)
        self.soc_percent        = 50.0
        self.max_charge_rate    = 0.5   # MW
        self.max_discharge_rate = 0.5   # MW
        self.current_power_mw   = 0.0   # + charging, − discharging
        self.cycle_count        = 0.0

    def charge(self, power_mw: float, dt: float = 1.0) -> float:
        """Charge at up to *power_mw* MW for *dt* hours. Returns actual MW."""
        power_mw = max(0.0, power_mw)
        effective = min(power_mw, self.max_charge_rate)
        headroom_mwh = (100.0 - self.soc_percent) / 100.0 * self.capacity_mwh
        actual_mw = min(effective, headroom_mwh / max(dt, 1e-9))
        energy_mwh = actual_mw * dt
        self.soc_percent = min(100.0, self.soc_percent + energy_mwh / self.capacity_mwh * 100.0)
        self.current_power_mw = actual_mw
        self.cycle_count += energy_mwh / self.capacity_mwh * 0.5
        return actual_mw

    def discharge(self, power_mw: float, dt: float = 1.0) -> float:
        """Discharge at up to *power_mw* MW for *dt* hours. Returns actual MW."""
        power_mw = max(0.0, power_mw)
        usable_mwh = max(0.0, self.soc_percent - 10.0) / 100.0 * self.capacity_mwh
        effective = min(power_mw, self.max_discharge_rate)
        actual_mw = min(effective, usable_mwh / max(dt, 1e-9))
        energy_mwh = actual_mw * dt
        self.soc_percent = max(0.0, self.soc_percent - energy_mwh / self.capacity_mwh * 100.0)
        self.current_power_mw = -actual_mw
        self.cycle_count += energy_mwh / self.capacity_mwh * 0.5
        return actual_mw

    def get_state(self) -> dict:
        return {
            "capacity_mwh":     self.capacity_mwh,
            "soc_percent":      round(self.soc_percent, 1),
            "current_power_mw": round(self.current_power_mw, 3),
            "cycle_count":      round(self.cycle_count, 3),
        }


# ─────────────────────────────────────────────────────────────────────────────
# Flexible Load  (individual controllable equipment with thermal inertia)
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class FlexibleLoad:
    """
    A single piece of controllable factory equipment.

    Thermal inertia is modelled via a ramp rate: `current_mw` moves toward
    `target_mw` at `ramp_rate_mw_per_hour` per simulated hour, never
    exceeding [min_mw, max_mw].
    """
    name: str
    min_mw: float
    max_mw: float
    ramp_rate_mw_per_hour: float
    current_mw: float = 0.0
    target_mw: float = 0.0

    def set_target(self, mw: float) -> None:
        self.target_mw = max(self.min_mw, min(self.max_mw, float(mw)))

    def step(self, dt: float = 1.0) -> None:
        """Advance current_mw toward target_mw for *dt* hours."""
        delta = self.target_mw - self.current_mw
        max_change = self.ramp_rate_mw_per_hour * dt
        if abs(delta) <= max_change:
            self.current_mw = self.target_mw
        else:
            self.current_mw += max_change * (1.0 if delta > 0 else -1.0)
        self.current_mw = max(self.min_mw, min(self.max_mw, self.current_mw))

    @property
    def headroom_mw(self) -> float:
        """Remaining capacity available above current target."""
        return self.max_mw - self.target_mw

    @property
    def reducible_mw(self) -> float:
        """Amount that can be reduced from current target."""
        return self.target_mw - self.min_mw


# ─────────────────────────────────────────────────────────────────────────────
# Abstract Factory Base Class
# ─────────────────────────────────────────────────────────────────────────────

class Factory(abc.ABC):
    """
    Abstract base class for industrial factories participating in
    solar demand-response.

    Subclasses must implement:
    - `_price_threshold`        — max ₹/kWh this factory accepts solar at
    - `_acceptance_probability` — probability of accepting when price is OK
    - `_flexible_loads`         — list of FlexibleLoad objects
    """

    def __init__(
        self,
        name: str,
        base_load_mw: float,
        flexible_loads: list[FlexibleLoad],
        battery: bool = False,
        cost_per_kwh_grid: float = 8.0,
        cost_per_kwh_solar: float = 3.2,
    ) -> None:
        self.name                  = name
        self.base_load_mw          = float(base_load_mw)
        self._flex_loads           = flexible_loads
        self.battery: Optional[FactoryBattery] = FactoryBattery() if battery else None
        self.cost_per_kwh_grid     = float(cost_per_kwh_grid)
        self.cost_per_kwh_solar    = float(cost_per_kwh_solar)

        self.flexible_capacity_mw  = sum(fl.max_mw for fl in self._flex_loads)
        self.current_load_mw       = float(base_load_mw)

        # Savings and energy tracking
        self.total_savings_today          = 0.0   # ₹
        self._solar_energy_accepted_mwh   = 0.0
        self._energy_history_mwh: list[float] = []

    # ── Core methods ──────────────────────────────────────────────────────────

    def update(self, dt: float = 1.0) -> float:
        """
        Advance factory state by *dt* hours.

        - Steps each flexible load toward its target (thermal inertia).
        - Recalculates current_load_mw.
        - Charges/discharges battery if present.
        - Records energy consumed this period.

        Returns
        -------
        float
            Total current load in MW.
        """
        for fl in self._flex_loads:
            fl.step(dt)

        flex_mw = sum(fl.current_mw for fl in self._flex_loads)
        self.current_load_mw = self.base_load_mw + flex_mw

        energy_mwh = self.current_load_mw * dt
        self._energy_history_mwh.append(round(energy_mwh, 3))

        return self.current_load_mw

    def increase_load(self, additional_mw: float) -> float:
        """
        Request to ramp up flexible loads by *additional_mw* MW.

        Distributes across flexible loads in order until the request is met.
        Targets are updated immediately; actual load ramps up over time via
        thermal inertia in subsequent `update()` calls.

        Returns
        -------
        float
            Actual MW of load increase committed (targets adjusted).
        """
        remaining = float(additional_mw)
        actual = 0.0
        for fl in self._flex_loads:
            can_add = min(remaining, fl.headroom_mw)
            if can_add > 0:
                fl.set_target(fl.target_mw + can_add)
                actual += can_add
                remaining -= can_add
            if remaining <= 0:
                break
        return actual

    def decrease_load(self, reduce_mw: float) -> float:
        """
        Request to ramp down flexible loads by *reduce_mw* MW.

        Reduces loads in reverse order (last-added first).

        Returns
        -------
        float
            Actual MW of load reduction committed (targets adjusted).
        """
        remaining = float(reduce_mw)
        actual = 0.0
        for fl in reversed(self._flex_loads):
            can_reduce = min(remaining, fl.reducible_mw)
            if can_reduce > 0:
                fl.set_target(fl.target_mw - can_reduce)
                actual += can_reduce
                remaining -= can_reduce
            if remaining <= 0:
                break
        return actual

    def accept_solar_offer(
        self, mw_offered: float, price_per_kwh: float = 3.2
    ) -> bool:
        """
        Decide whether to accept a solar energy offer.

        Decision logic (common to all factories):
          1. Reject immediately if already at maximum load.
          2. Reject if offered price >= factory's price threshold.
          3. Accept with probability = _acceptance_probability.
          4. On acceptance, increase load and track solar energy used.

        Parameters
        ----------
        mw_offered : float
            MW of solar power offered.
        price_per_kwh : float
            Offered price in ₹/kWh.

        Returns
        -------
        bool
            True if offer accepted.
        """
        # Already at max — cannot absorb more
        max_possible = self.base_load_mw + self.flexible_capacity_mw
        if self.current_load_mw >= max_possible * 0.99:
            return False

        # Price check
        if price_per_kwh >= self._price_threshold:
            return False

        # Probabilistic rejection (production schedule constraints etc.)
        if random.random() > self._acceptance_probability:
            return False

        # Accept — ramp up load
        actual_mw = self.increase_load(mw_offered)
        if actual_mw <= 0:
            return False

        # Track solar energy (assume 1 hour — dt will refine on next update)
        self._solar_energy_accepted_mwh += actual_mw * 1.0
        self.total_savings_today = self.calculate_savings()
        return True

    def calculate_savings(self) -> float:
        """
        Return today's cost savings in ₹ from using solar vs grid.

        Savings = solar_energy_mwh × 1000 kWh/MWh × (grid_rate - solar_rate)
        """
        rate_diff = self.cost_per_kwh_grid - self.cost_per_kwh_solar
        return self._solar_energy_accepted_mwh * 1_000.0 * rate_diff

    def get_state(self) -> dict:
        """Return a complete snapshot of the factory state."""
        flex_total = sum(fl.current_mw for fl in self._flex_loads)
        max_load   = self.base_load_mw + self.flexible_capacity_mw
        return {
            "name":                       self.name,
            "base_load_mw":               self.base_load_mw,
            "current_load_mw":            round(self.current_load_mw, 2),
            "flexible_load_mw":           round(flex_total, 2),
            "flexible_capacity_mw":       self.flexible_capacity_mw,
            "load_factor_pct":            round(self.current_load_mw / max_load * 100, 1),
            "price_threshold_inr":        self._price_threshold,
            "acceptance_probability_pct": round(self._acceptance_probability * 100, 0),
            "flexible_loads": {
                fl.name: {
                    "current_mw": round(fl.current_mw, 2),
                    "target_mw":  round(fl.target_mw, 2),
                    "max_mw":     fl.max_mw,
                }
                for fl in self._flex_loads
            },
            "solar_energy_accepted_mwh":  round(self._solar_energy_accepted_mwh, 3),
            "total_savings_today_inr":    round(self.total_savings_today, 2),
            "energy_history_mwh":         self._energy_history_mwh[-24:],  # last 24 hours
            "battery":                    self.battery.get_state() if self.battery else None,
        }

    # ── Abstract properties (subclasses define acceptance behaviour) ──────────

    @property
    @abc.abstractmethod
    def _price_threshold(self) -> float:
        """Max ₹/kWh this factory will accept solar at."""

    @property
    @abc.abstractmethod
    def _acceptance_probability(self) -> float:
        """Probability of accepting when price is below threshold (0–1)."""


# ─────────────────────────────────────────────────────────────────────────────
# CLASS 1: Textile Factory
# ─────────────────────────────────────────────────────────────────────────────

class TextileFactory(Factory):
    """
    Textile manufacturing facility.

    Base load : 100 MW  (spinning, weaving, dyeing lines)
    Flexible  :  47 MW  (chillers, water pumps, compressors, EV charging)

    Acceptance: price < ₹5/kWh, 70 % probability
    Flexibility rationale: chillers can pre-cool looms; pumps can run early
    morning to fill storage tanks; compressors build pressure reserves; EV
    forklifts charge when solar is cheap.
    """

    def __init__(self, battery: bool = False) -> None:
        flex_loads = [
            FlexibleLoad("Chillers",     min_mw=0.0, max_mw=20.0, ramp_rate_mw_per_hour=5.0),
            FlexibleLoad("WaterPumps",   min_mw=0.0, max_mw=12.0, ramp_rate_mw_per_hour=4.0),
            FlexibleLoad("Compressors",  min_mw=0.0, max_mw=10.0, ramp_rate_mw_per_hour=3.0),
            FlexibleLoad("EVCharging",   min_mw=0.0, max_mw= 5.0, ramp_rate_mw_per_hour=5.0),
        ]
        super().__init__(
            name="Textile Factory",
            base_load_mw=100.0,
            flexible_loads=flex_loads,
            battery=battery,
        )

    @property
    def _price_threshold(self) -> float:
        return 5.0   # ₹/kWh

    @property
    def _acceptance_probability(self) -> float:
        return 0.70


# ─────────────────────────────────────────────────────────────────────────────
# CLASS 2: Dairy Factory
# ─────────────────────────────────────────────────────────────────────────────

class DairyFactory(Factory):
    """
    Dairy processing facility.

    Base load : 80 MW  (bottling lines, packaging, refrigeration backbone)
    Flexible  : 46 MW  (pasteurization, chillers, CIP cleaning, ice making)

    Acceptance: price < ₹4.5/kWh, 75 % probability
    Flexibility rationale: pasteurization batches can be scheduled early;
    chillers can over-cool tanks building thermal mass; CIP (clean-in-place)
    cycles can shift to midday; ice making can run ahead of peak demand.

    Production-schedule awareness: acceptance probability accounts for the
    fact that some hours are committed to critical production runs.
    """

    def __init__(self, battery: bool = False) -> None:
        flex_loads = [
            FlexibleLoad("Pasteurization", min_mw=0.0, max_mw=15.0, ramp_rate_mw_per_hour=3.0),
            FlexibleLoad("Chillers",       min_mw=0.0, max_mw=18.0, ramp_rate_mw_per_hour=6.0),
            FlexibleLoad("CIPCleaning",    min_mw=0.0, max_mw= 8.0, ramp_rate_mw_per_hour=2.0),
            FlexibleLoad("IceMaking",      min_mw=0.0, max_mw= 5.0, ramp_rate_mw_per_hour=5.0),
        ]
        super().__init__(
            name="Dairy Factory",
            base_load_mw=80.0,
            flexible_loads=flex_loads,
            battery=battery,
        )

    @property
    def _price_threshold(self) -> float:
        return 4.5   # ₹/kWh

    @property
    def _acceptance_probability(self) -> float:
        return 0.75


# ─────────────────────────────────────────────────────────────────────────────
# CLASS 3: Cold Storage Factory
# ─────────────────────────────────────────────────────────────────────────────

class ColdStorageFactory(Factory):
    """
    Large cold-storage and distribution centre.

    Base load : 150 MW  (refrigeration baseline, conveyor systems, lighting)
    Flexible  :  53 MW  (deep refrigeration, dehumidifiers, dock heating)

    Acceptance: price < ₹4/kWh, 80 % probability
    Flexibility rationale: refrigerated chambers can be over-cooled from
    −18 °C to −22 °C during cheap solar hours, acting as a thermal battery;
    dehumidifiers can run early to reduce afternoon load; dock-door heating
    can pre-heat during midday sun.

    Highest acceptance probability: thermal storage capability makes this
    factory the most flexible demand-response participant.
    """

    def __init__(self, battery: bool = False) -> None:
        flex_loads = [
            FlexibleLoad("Refrigeration",   min_mw=0.0, max_mw=40.0, ramp_rate_mw_per_hour=8.0),
            FlexibleLoad("Dehumidifiers",   min_mw=0.0, max_mw= 8.0, ramp_rate_mw_per_hour=4.0),
            FlexibleLoad("DockDoorHeating", min_mw=0.0, max_mw= 5.0, ramp_rate_mw_per_hour=5.0),
        ]
        super().__init__(
            name="Cold Storage Factory",
            base_load_mw=150.0,
            flexible_loads=flex_loads,
            battery=battery,
        )

    @property
    def _price_threshold(self) -> float:
        return 4.0   # ₹/kWh — most price-sensitive (largest buyer)

    @property
    def _acceptance_probability(self) -> float:
        return 0.80
