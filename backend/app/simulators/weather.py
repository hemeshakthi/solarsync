"""
Weather Simulator
─────────────────
Realistic cloud movement and solar irradiance for Tamil Nadu solar farms.

Features
--------
- Accurate solar geometry (declination, equation of time, hour angle)
- Cloud dynamics: random-walk background + discrete cloud-event model
- Temperature: daily sine peaking at 2 PM (Tamil Nadu climate)
- Wind: daytime ramp pattern
- Forecast: persistence model with mean-reversion
- SolarFarm-compatible: get_conditions(hour) → {irradiance_wm2, ...}

Usage
-----
    from backend.app.simulators.weather import WeatherSimulator

    ws = WeatherSimulator(cloud_seed=42)
    for _ in range(12):
        ws.update(dt=1.0)
        print(ws.get_state())
        print(ws.get_forecast(hours_ahead=2))
"""

from __future__ import annotations

import math
import random
from datetime import datetime, timedelta
from typing import Optional


# ─────────────────────────────────────────────────────────────────────────────
# Site constants
# ─────────────────────────────────────────────────────────────────────────────

_DEFAULT_LAT   = 11.0    # °N  — Tamil Nadu centre
_DEFAULT_LON   = 78.0    # °E
_IST_MERIDIAN  = 82.5    # standard meridian for IST (UTC+5:30)
_ATMOSPHERE    = 0.85    # clear-sky atmospheric transmittance


# ─────────────────────────────────────────────────────────────────────────────
# WeatherSimulator
# ─────────────────────────────────────────────────────────────────────────────

class WeatherSimulator:
    """
    Hourly weather simulator for a Tamil Nadu solar farm.

    Parameters
    ----------
    lat : float
        Site latitude in °N (default 11.0).
    lon : float
        Site longitude in °E (default 78.0).
    start_time : datetime | None
        Simulation start (default today at 06:00 local).
    cloud_seed : int | None
        Random seed for reproducible sequences.
    """

    def __init__(
        self,
        lat: float = _DEFAULT_LAT,
        lon: float = _DEFAULT_LON,
        start_time: Optional[datetime] = None,
        cloud_seed: Optional[int] = None,
    ) -> None:
        self.lat = float(lat)
        self.lon = float(lon)

        if start_time is None:
            start_time = datetime.now().replace(
                hour=6, minute=0, second=0, microsecond=0
            )
        self.current_time: datetime = start_time

        self._rng = random.Random(cloud_seed)   # isolated RNG for reproducibility

        # ── Initial state ─────────────────────────────────────────────────
        self.cloud_cover_percent = float(self._rng.uniform(5, 20))    # start mostly clear
        self.cloud_velocity_kmh  = float(self._rng.uniform(10, 25))
        self.temperature_c       = self._base_temperature(start_time.hour)
        self.wind_speed_kmh      = float(self._rng.uniform(5, 12))
        self.humidity_percent    = float(self._rng.uniform(50, 70))

        # ── Active cloud events ───────────────────────────────────────────
        # List of {"coverage": float, "remaining_hours": float}
        self._cloud_events: list[dict] = []

    # ── Core simulation ───────────────────────────────────────────────────────

    def update(self, dt: float = 1.0) -> None:
        """
        Advance weather state by *dt* hours.

        Steps
        -----
        1. Advance clock.
        2. Apply active cloud events; remove expired ones.
        3. Possibly generate a new cloud event (10 %/hr, afternoon bias).
        4. Background cloud random walk with mean-reversion to 20 % clear.
        5. Update temperature, wind, humidity from daily patterns.
        """
        self.current_time += timedelta(hours=dt)
        hour = self.current_time.hour + self.current_time.minute / 60.0

        # 2. Active cloud events — blend highest coverage into background
        if self._cloud_events:
            peak_cover = max(e["coverage"] for e in self._cloud_events)
            self.cloud_cover_percent = max(self.cloud_cover_percent, peak_cover * 0.90)
            self._cloud_events = [
                {**e, "remaining_hours": e["remaining_hours"] - dt}
                for e in self._cloud_events
                if e["remaining_hours"] > dt
            ]

        # 3. Cloud event arrival (afternoon convection: 2× probability 11–16 h)
        event_prob = 0.10 * dt
        if 11.0 <= hour <= 16.0:
            event_prob *= 1.8
        if self._rng.random() < event_prob:
            self.generate_cloud_event()

        # 4. Background cloud: random walk + mean-reversion toward 20 %
        noise    = self._rng.gauss(0, 5.0) * dt
        mean_rev = (20.0 - self.cloud_cover_percent) * 0.05 * dt
        self.cloud_cover_percent = max(
            0.0, min(100.0, self.cloud_cover_percent + noise + mean_rev)
        )

        # 5. Cloud velocity drift
        self.cloud_velocity_kmh = max(
            5.0,
            min(40.0, self.cloud_velocity_kmh + self._rng.gauss(0, 2.0) * dt),
        )

        # 6. Temperature: deterministic base + noise
        self.temperature_c = (
            self._base_temperature(hour) + self._rng.gauss(0, 0.5) * dt
        )

        # 7. Wind: daytime increase, peaks mid-afternoon
        base_wind = 5.0 + 15.0 * max(0.0, math.sin((hour - 6.0) * math.pi / 12.0))
        self.wind_speed_kmh = max(
            2.0, min(40.0, base_wind + self._rng.gauss(0, 2.0) * dt)
        )

        # 8. Humidity: inverse of temperature, more variable at midday
        base_hum = 75.0 - 30.0 * max(0.0, math.sin((hour - 6.0) * math.pi / 12.0))
        self.humidity_percent = max(
            20.0, min(95.0, base_hum + self._rng.gauss(0, 3.0) * dt)
        )

    # ── Solar geometry ────────────────────────────────────────────────────────

    def get_sun_angle(self, at_time: Optional[datetime] = None) -> float:
        """
        Solar elevation angle in degrees above the horizon.

        Accounts for declination, equation of time, longitude offset from IST.

        Parameters
        ----------
        at_time : datetime | None
            Compute for this instant; defaults to current_time.

        Returns
        -------
        float
            Elevation in degrees. Negative = below horizon.
        """
        t = at_time or self.current_time
        hour       = t.hour + t.minute / 60.0 + t.second / 3600.0
        day_of_year= t.timetuple().tm_yday

        # Solar declination (Cooper's equation)
        declination = 23.45 * math.sin(
            math.radians((284 + day_of_year) * 360.0 / 365.0)
        )

        # Equation of time (minutes) — Spencer's formula
        B   = math.radians((day_of_year - 1) * 360.0 / 365.0)
        eot = 229.18 * (
            0.000075
            + 0.001868 * math.cos(B)
            - 0.032077 * math.sin(B)
            - 0.014615 * math.cos(2 * B)
            - 0.040890 * math.sin(2 * B)
        )

        # Local solar time
        lst        = hour + (self.lon - _IST_MERIDIAN) / 15.0 + eot / 60.0
        hour_angle = (lst - 12.0) * 15.0   # degrees (+ve afternoon)

        lat  = math.radians(self.lat)
        decl = math.radians(declination)
        ha   = math.radians(hour_angle)

        sin_elev = (
            math.sin(lat) * math.sin(decl)
            + math.cos(lat) * math.cos(decl) * math.cos(ha)
        )
        return math.degrees(math.asin(max(-1.0, min(1.0, sin_elev))))

    # ── Irradiance ────────────────────────────────────────────────────────────

    def get_irradiance(self, at_time: Optional[datetime] = None) -> float:
        """
        Global horizontal irradiance (GHI) in W/m².

        Formula
        -------
        GHI = 1000 × sin(α) × τ_atm × (1 − cloud_cover × 0.8)

        where α = solar elevation angle, τ_atm = 0.85 (atmospheric transmittance).

        Returns
        -------
        float
            Irradiance in [0, 1000] W/m².
        """
        angle = self.get_sun_angle(at_time)
        if angle <= 0.0:
            return 0.0
        cloud_factor = 1.0 - (self.cloud_cover_percent / 100.0) * 0.80
        irr = 1000.0 * math.sin(math.radians(angle)) * _ATMOSPHERE * cloud_factor
        return max(0.0, min(1000.0, irr))

    # ── Cloud events ──────────────────────────────────────────────────────────

    def generate_cloud_event(self) -> dict:
        """
        Randomly generate a discrete cloud passage event.

        Cloud characteristics
        ---------------------
        - Coverage  : 30–80 %
        - Duration  : 30–120 minutes (0.5–2 hours)
        - Velocity  : 10–30 km/h

        Returns
        -------
        dict
            Event dict added to the active event list.
        """
        duration = self._rng.uniform(0.5, 2.0)
        event = {
            "coverage":        self._rng.uniform(30.0, 80.0),
            "duration_hours":  duration,
            "remaining_hours": duration,
            "velocity_kmh":    self._rng.uniform(10.0, 30.0),
        }
        self._cloud_events.append(event)
        return event

    # ── Forecast ──────────────────────────────────────────────────────────────

    def get_forecast(self, hours_ahead: float = 1.0) -> dict:
        """
        Predict weather *hours_ahead* hours in the future.

        Model
        -----
        Persistence with mean-reversion:
          cloud(t+h) = cloud(t) + 0.10 × h × (20 − cloud(t))

        Temperature and irradiance use the deterministic daily pattern,
        so their forecast is exact (no uncertainty model applied here).

        Parameters
        ----------
        hours_ahead : float
            Forecast horizon in hours.

        Returns
        -------
        dict
            Predicted: cloud_cover_pct, temperature_c, wind_speed_kmh,
            irradiance_wm2, sun_angle_deg.
        """
        future_time = self.current_time + timedelta(hours=hours_ahead)
        future_hour = future_time.hour + future_time.minute / 60.0

        # Cloud: persistence + mean-reversion
        future_cloud = max(
            0.0,
            min(
                100.0,
                self.cloud_cover_percent
                + 0.10 * hours_ahead * (20.0 - self.cloud_cover_percent),
            ),
        )

        # Temperature: deterministic
        future_temp = self._base_temperature(future_hour)

        # Wind: deterministic pattern
        future_wind = max(
            2.0,
            5.0 + 15.0 * max(0.0, math.sin((future_hour - 6.0) * math.pi / 12.0)),
        )

        # Irradiance for forecast
        sun_angle = self.get_sun_angle(at_time=future_time)
        if sun_angle > 0.0:
            cf  = 1.0 - (future_cloud / 100.0) * 0.80
            irr = max(0.0, min(1000.0,
                1000.0 * math.sin(math.radians(sun_angle)) * _ATMOSPHERE * cf))
        else:
            irr = 0.0

        return {
            "hours_ahead":       hours_ahead,
            "forecast_time":     future_time.strftime("%H:%M"),
            "cloud_cover_pct":   round(future_cloud, 1),
            "temperature_c":     round(future_temp, 1),
            "wind_speed_kmh":    round(future_wind, 1),
            "irradiance_wm2":    round(irr, 1),
            "sun_angle_deg":     round(sun_angle, 2),
        }

    # ── SolarFarm-compatible interface ────────────────────────────────────────

    def get_conditions(self, hour: float) -> dict:
        """
        Return weather conditions for a given simulation hour.

        Compatible with SolarFarm._fetch_weather(hour).

        Parameters
        ----------
        hour : float
            Simulation hour (0–23, fractional hours supported).

        Returns
        -------
        dict
            Keys: irradiance_wm2, cloud_cover_pct, ambient_temp_c.
        """
        # Sync clock to requested hour
        self.current_time = self.current_time.replace(
            hour=int(hour) % 24,
            minute=int((hour % 1) * 60),
            second=0,
        )
        return {
            "irradiance_wm2":  round(self.get_irradiance(), 1),
            "cloud_cover_pct": round(self.cloud_cover_percent, 1),
            "ambient_temp_c":  round(self.temperature_c, 1),
        }

    # ── State ─────────────────────────────────────────────────────────────────

    def get_state(self) -> dict:
        """Return a complete snapshot of weather state."""
        return {
            "current_time":        self.current_time.strftime("%Y-%m-%d %H:%M"),
            "current_hour":        round(
                self.current_time.hour + self.current_time.minute / 60.0, 2
            ),
            "sun_angle_deg":       round(self.get_sun_angle(), 2),
            "irradiance_wm2":      round(self.get_irradiance(), 1),
            "cloud_cover_pct":     round(self.cloud_cover_percent, 1),
            "cloud_velocity_kmh":  round(self.cloud_velocity_kmh, 1),
            "temperature_c":       round(self.temperature_c, 1),
            "wind_speed_kmh":      round(self.wind_speed_kmh, 1),
            "humidity_percent":    round(self.humidity_percent, 1),
            "active_cloud_events": len(self._cloud_events),
        }

    # ── Private helpers ───────────────────────────────────────────────────────

    def _base_temperature(self, hour: float) -> float:
        """
        Deterministic daily temperature pattern for Tamil Nadu.

        Peak at 14:00 (2 PM):
            T(h) = 30 + 8 × sin((h − 8) × π / 12)
            At h=14: sin((14−8)×π/12) = sin(π/2) = 1  → 38 °C peak ✓
            At h= 2: sin(( 2−8)×π/12) = sin(−π/2) = −1 → 22 °C trough ✓
        """
        return 30.0 + 8.0 * math.sin((hour - 8.0) * math.pi / 12.0)
