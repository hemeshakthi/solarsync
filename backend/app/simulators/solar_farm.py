"""
Solar Farm Simulator
────────────────────
Physics-based simulation of an 850 MW solar farm at Ramanathapuram, TN.

Subsystems
----------
1. Solar Panels  — irradiance → DC power with angle/throttle control
2. Inverter      — DC → AC with throttle cap and max-capacity limit
3. Battery       — SoC, charge/discharge, temperature effects, cycle wear
4. Weather       — integrated via WeatherSimulator (Component 8) or built-in fallback

Usage
-----
    from backend.app.simulators.solar_farm import SolarFarm

    farm   = SolarFarm()
    output = farm.update(dt=1.0)   # advance 1 hour, returns MW
    state  = farm.get_state()
    stats  = farm.get_statistics()
"""

from __future__ import annotations

import math

# ── Optional WeatherSimulator integration (Component 8) ──────────────────────
try:
    from backend.app.simulators.weather import WeatherSimulator
    _WEATHER_AVAILABLE = True
except ImportError:
    _WEATHER_AVAILABLE = False

# ─────────────────────────────────────────────────────────────────────────────
# Constants
# ─────────────────────────────────────────────────────────────────────────────

_LATITUDE_DEG          = 9.37    # Ramanathapuram, Tamil Nadu
_PANEL_ANGLE_MIN       = -5.0    # degrees
_PANEL_ANGLE_MAX       = 30.0    # degrees
_INVERTER_MIN          = 80.0    # %
_INVERTER_MAX          = 100.0   # %
_PANEL_DEGRADE_PER_HR  = 1e-5    # fraction/hour  (~8.76 % over 100 years)
_BATT_MIN_SOC          = 10.0    # % reserve — never discharged below this


# ─────────────────────────────────────────────────────────────────────────────
# Built-in weather fallback (used when WeatherSimulator is not installed)
# ─────────────────────────────────────────────────────────────────────────────

class _SimpleWeather:
    """Deterministic irradiance model — sine curve peaking at solar noon."""

    def get_conditions(self, hour: float) -> dict:
        if 6.0 <= hour <= 18.0:
            irradiance = 1000.0 * math.sin((hour - 6.0) * math.pi / 12.0)
        else:
            irradiance = 0.0
        return {
            "irradiance_wm2":  round(max(0.0, irradiance), 1),
            "cloud_cover_pct": 10.0,
            "ambient_temp_c":  30.0 + 5.0 * math.sin((hour - 6.0) * math.pi / 12.0),
        }


# ─────────────────────────────────────────────────────────────────────────────
# SolarFarm
# ─────────────────────────────────────────────────────────────────────────────

class SolarFarm:
    """
    Physics-based solar farm simulator.

    Parameters
    ----------
    capacity_mw : float
        Nameplate AC capacity (default 850 MW).
    battery_capacity_mwh : float
        Usable battery energy capacity (default 50 MWh).
    location : str
        Human-readable site name (informational only).
    """

    # ── Constructor ───────────────────────────────────────────────────────────

    def __init__(
        self,
        capacity_mw: float = 850.0,
        battery_capacity_mwh: float = 50.0,
        location: str = "Ramanathapuram, TN",
    ) -> None:
        self.capacity_mw          = float(capacity_mw)
        self.battery_capacity_mwh = float(battery_capacity_mwh)
        self.location             = location

        # ── Solar panels ──────────────────────────────────────────────────
        self.current_output_mw = 0.0
        self.panel_angle       = _LATITUDE_DEG   # start at latitude-optimal fixed tilt
        self.optimal_angle     = _LATITUDE_DEG   # updated each step
        self.panel_efficiency  = 1.0             # degrades over time (min 0.80)

        # ── Inverter ──────────────────────────────────────────────────────
        self.inverter_throttle = 100.0           # %
        self.max_capacity_mw   = float(capacity_mw)

        # ── Battery ───────────────────────────────────────────────────────
        self.soc_percent         = 50.0          # %
        self.current_power_mw    = 0.0           # + charging, − discharging
        self.max_charge_rate     = 25.0          # MW
        self.max_discharge_rate  = 25.0          # MW
        self.battery_temperature = 25.0          # °C
        self.cycle_count         = 0.0           # equivalent full cycles

        # ── Weather ───────────────────────────────────────────────────────
        self._weather: WeatherSimulator | _SimpleWeather = (
            WeatherSimulator() if _WEATHER_AVAILABLE else _SimpleWeather()
        )
        self.irradiance_wm2  = 0.0
        self.cloud_cover_pct = 0.0
        self.ambient_temp_c  = 30.0

        # ── Internal time state ───────────────────────────────────────────
        self._hour          = 6.0    # current simulation hour (0–23)
        self._day_of_year   = 172    # ~June 21 (high solar irradiance in TN)
        self._elapsed_hours = 0.0

        # ── Statistics ────────────────────────────────────────────────────
        self.total_generated_mwh = 0.0
        self.total_curtailed_mwh = 0.0
        self.total_exported_mwh  = 0.0
        self.battery_cycles      = 0.0

    # ── Core API ──────────────────────────────────────────────────────────────

    def update(self, dt: float = 1.0) -> float:
        """
        Advance the simulation by *dt* hours.

        Steps
        -----
        1. Fetch weather for the current hour.
        2. Recalculate optimal panel angle from sun geometry.
        3. Compute DC output (irradiance × efficiency × angle × throttle).
        4. Apply inverter throttle → AC output.
        5. Update battery temperature from charge/discharge heat.
        6. Accumulate statistics.
        7. Degrade panel efficiency by a tiny amount.

        Returns
        -------
        float
            Net AC output in MW after inverter throttle.
        """
        # 1. Weather
        weather = self._fetch_weather(self._hour)
        self.irradiance_wm2  = float(weather.get("irradiance_wm2",  0.0))
        self.cloud_cover_pct = float(weather.get("cloud_cover_pct", 0.0))
        self.ambient_temp_c  = float(weather.get("ambient_temp_c",  30.0))

        # 2. Optimal tilt angle from solar geometry
        self.optimal_angle = _calc_optimal_angle(self._hour, self._day_of_year)

        # 3. DC power
        irr_fraction    = self.irradiance_wm2 / 1000.0
        angle_eff       = _angle_efficiency(self.panel_angle, self.optimal_angle)
        throttle_factor = self.inverter_throttle / 100.0

        raw_dc_mw = (
            self.capacity_mw * irr_fraction * angle_eff * self.panel_efficiency
        )
        raw_dc_mw = max(0.0, raw_dc_mw)

        # 4. AC output after inverter throttle and nameplate cap
        ac_output_mw = min(raw_dc_mw * throttle_factor, self.max_capacity_mw)
        self.current_output_mw = ac_output_mw

        # 5. Battery thermal update
        self._update_battery_temperature(dt)

        # 6. Statistics
        self.total_generated_mwh += raw_dc_mw * dt
        self.total_exported_mwh  += ac_output_mw * dt

        curtailed_this_step = max(0.0, raw_dc_mw - ac_output_mw) * dt
        self.total_curtailed_mwh += curtailed_this_step

        # 7. Panel degradation
        self.panel_efficiency = max(
            0.80,
            self.panel_efficiency - _PANEL_DEGRADE_PER_HR * dt,
        )

        # Advance time
        self._hour = (self._hour + dt) % 24.0
        self._elapsed_hours += dt

        return ac_output_mw

    # ── Control methods ───────────────────────────────────────────────────────

    def set_panel_angle(self, angle: float) -> float:
        """
        Tilt the panels to *angle* degrees. Clamped to [−5°, 30°].

        Returns the actual angle applied.
        """
        self.panel_angle = float(
            max(_PANEL_ANGLE_MIN, min(_PANEL_ANGLE_MAX, angle))
        )
        return self.panel_angle

    def set_inverter_throttle(self, percent: float) -> float:
        """
        Set inverter throttle to *percent* %. Clamped to [80%, 100%].

        Returns the actual throttle applied.
        """
        self.inverter_throttle = float(
            max(_INVERTER_MIN, min(_INVERTER_MAX, percent))
        )
        return self.inverter_throttle

    def charge_battery(self, power_mw: float, dt: float = 1.0) -> float:
        """
        Attempt to charge the battery at *power_mw* MW for *dt* hours.

        Limits applied
        --------------
        - max_charge_rate (25 MW)
        - Remaining SoC headroom (100 % ceiling)
        - Temperature derating: above 40 °C charge rate is reduced by 2 %/°C

        Returns
        -------
        float
            Actual average charge power in MW.
        """
        power_mw = max(0.0, power_mw)

        # Temperature derating above 40 °C
        temp_derate = 1.0
        if self.battery_temperature > 40.0:
            temp_derate = max(0.5, 1.0 - (self.battery_temperature - 40.0) * 0.02)

        effective_rate = min(power_mw, self.max_charge_rate * temp_derate)

        # Cap by available headroom
        headroom_mwh   = (100.0 - self.soc_percent) / 100.0 * self.battery_capacity_mwh
        max_from_cap   = headroom_mwh / max(dt, 1e-9)
        actual_mw      = min(effective_rate, max_from_cap)

        # Apply to SoC and track cycles
        energy_mwh       = actual_mw * dt
        self.soc_percent = min(
            100.0,
            self.soc_percent + energy_mwh / self.battery_capacity_mwh * 100.0,
        )
        self.current_power_mw  =  actual_mw
        self.cycle_count      += energy_mwh / self.battery_capacity_mwh * 0.5
        self.battery_cycles    =  self.cycle_count

        return actual_mw

    def discharge_battery(self, power_mw: float, dt: float = 1.0) -> float:
        """
        Attempt to discharge the battery at *power_mw* MW for *dt* hours.

        Limits applied
        --------------
        - max_discharge_rate (25 MW)
        - 10 % SoC reserve (never discharged below this floor)
        - Temperature derating: below 10 °C discharge rate is reduced by 2 %/°C

        Returns
        -------
        float
            Actual average discharge power in MW (positive value).
        """
        power_mw = max(0.0, power_mw)

        # Temperature derating below 10 °C
        temp_derate = 1.0
        if self.battery_temperature < 10.0:
            temp_derate = max(0.5, 1.0 - (10.0 - self.battery_temperature) * 0.02)

        effective_rate = min(power_mw, self.max_discharge_rate * temp_derate)

        # Cap by usable SoC (above 10 % reserve)
        usable_soc     = max(0.0, self.soc_percent - _BATT_MIN_SOC)
        usable_mwh     = usable_soc / 100.0 * self.battery_capacity_mwh
        max_from_cap   = usable_mwh / max(dt, 1e-9)
        actual_mw      = min(effective_rate, max_from_cap)

        # Apply to SoC and track cycles
        energy_mwh       = actual_mw * dt
        self.soc_percent = max(
            0.0,
            self.soc_percent - energy_mwh / self.battery_capacity_mwh * 100.0,
        )
        self.current_power_mw  = -actual_mw
        self.cycle_count      += energy_mwh / self.battery_capacity_mwh * 0.5
        self.battery_cycles    =  self.cycle_count

        return actual_mw

    # ── State / statistics ────────────────────────────────────────────────────

    def get_state(self) -> dict:
        """Return a complete snapshot of all subsystem states."""
        return {
            # Identity
            "location":             self.location,
            "capacity_mw":          self.capacity_mw,
            "current_hour":         round(self._hour, 2),
            "elapsed_hours":        round(self._elapsed_hours, 2),
            # Solar panels
            "current_output_mw":    round(self.current_output_mw, 3),
            "panel_angle":          round(self.panel_angle, 2),
            "optimal_angle":        round(self.optimal_angle, 2),
            "panel_efficiency":     round(self.panel_efficiency, 6),
            # Inverter
            "inverter_throttle":    round(self.inverter_throttle, 1),
            "max_capacity_mw":      self.max_capacity_mw,
            # Battery
            "soc_percent":          round(self.soc_percent, 2),
            "current_power_mw":     round(self.current_power_mw, 3),
            "max_charge_rate":      self.max_charge_rate,
            "max_discharge_rate":   self.max_discharge_rate,
            "battery_temperature":  round(self.battery_temperature, 1),
            "cycle_count":          round(self.cycle_count, 4),
            # Weather
            "irradiance_wm2":       round(self.irradiance_wm2, 1),
            "cloud_cover_pct":      round(self.cloud_cover_pct, 1),
            "ambient_temp_c":       round(self.ambient_temp_c, 1),
        }

    def get_statistics(self) -> dict:
        """Return cumulative performance statistics."""
        generated = self.total_generated_mwh
        utilisation = (
            self.total_exported_mwh / (generated + 1e-9)
        ) * 100.0

        return {
            "total_generated_mwh":  round(generated, 3),
            "total_curtailed_mwh":  round(self.total_curtailed_mwh, 3),
            "total_exported_mwh":   round(self.total_exported_mwh, 3),
            "battery_cycles":       round(self.battery_cycles, 4),
            "panel_efficiency_pct": round(self.panel_efficiency * 100.0, 4),
            "utilisation_pct":      round(utilisation, 2),
            "elapsed_hours":        round(self._elapsed_hours, 1),
        }

    # ── Private helpers ───────────────────────────────────────────────────────

    def _fetch_weather(self, hour: float) -> dict:
        """Call WeatherSimulator (or fallback) and return weather dict."""
        try:
            return self._weather.get_conditions(hour)
        except Exception:
            irr = 1000.0 * math.sin((hour - 6.0) * math.pi / 12.0) if 6 <= hour <= 18 else 0.0
            return {
                "irradiance_wm2":  max(0.0, irr),
                "cloud_cover_pct": 10.0,
                "ambient_temp_c":  30.0,
            }

    def _update_battery_temperature(self, dt: float) -> None:
        """
        Battery thermal model.

        Heat generated ∝ |current_power_mw| (simplified I²R losses).
        Cooling ∝ (battery_temp − ambient_temp) × heat-transfer coefficient.
        """
        heat_generated       = abs(self.current_power_mw) * 0.05   # °C per MW per hour
        cooling              = (self.battery_temperature - self.ambient_temp_c) * 0.10
        self.battery_temperature += (heat_generated - cooling) * dt
        self.battery_temperature  = max(5.0, min(60.0, self.battery_temperature))


# ─────────────────────────────────────────────────────────────────────────────
# Module-level physics helpers (used by SolarFarm and importable for tests)
# ─────────────────────────────────────────────────────────────────────────────

def _calc_optimal_angle(hour: float, day_of_year: int) -> float:
    """
    Estimate optimal panel tilt angle (°) for Ramanathapuram at *hour*.

    Uses simplified solar geometry:
      - Solar declination varies ±23.45° over the year.
      - Hour angle is 0° at solar noon, ±15°/hour.
      - Optimal tilt = solar zenith angle (panel faces the sun).

    Returns angle clamped to [0°, 30°].
    """
    # Declination (°) — Cooper's equation
    declination = 23.45 * math.sin(math.radians((284 + day_of_year) * 360.0 / 365.0))

    # Hour angle (°): 0 at noon, negative in morning
    hour_angle = (hour - 12.0) * 15.0

    lat  = math.radians(_LATITUDE_DEG)
    decl = math.radians(declination)
    ha   = math.radians(hour_angle)

    sin_elev = (
        math.sin(lat) * math.sin(decl)
        + math.cos(lat) * math.cos(decl) * math.cos(ha)
    )
    sin_elev        = max(-1.0, min(1.0, sin_elev))
    solar_elevation = math.degrees(math.asin(sin_elev))

    # Zenith = complement of elevation; panel perpendicular to sun
    zenith = 90.0 - solar_elevation
    return float(max(0.0, min(30.0, zenith)))


def _angle_efficiency(panel_angle: float, optimal_angle: float) -> float:
    """
    Panel angle efficiency.

        efficiency = 1.0 − |panel_angle − optimal_angle| × 0.02

    Clamped to [0.5, 1.0].
    """
    eff = 1.0 - abs(panel_angle - optimal_angle) * 0.02
    return float(max(0.5, min(1.0, eff)))
