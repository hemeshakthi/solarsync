"""
NASA POWER API - Real Weather Data Downloader
Solar Curtailment Dataset for Tamil Nadu, India

Downloads 2 years of hourly weather data from NASA POWER API for Ramanathapuram,
Tamil Nadu and generates a complete 24-column dataset for solar curtailment analysis.

Location: Ramanathapuram, Tamil Nadu (9.37°N, 78.83°E)
Date Range: 2023-01-01 to 2025-01-31
"""

import requests
import pandas as pd
import numpy as np
from datetime import datetime, timedelta
import time
from tqdm import tqdm
import json
import os
import sys

# ─────────────────────────────────────────────────────────────────────────────
# CONFIGURATION
# ─────────────────────────────────────────────────────────────────────────────

NASA_API_URL = "https://power.larc.nasa.gov/api/temporal/hourly/point"
LATITUDE = 9.37
LONGITUDE = 78.83
START_DATE = "20230101"
END_DATE = "20250131"
COMMUNITY = "RE"

PARAMETERS = [
    "ALLSKY_SFC_SW_DWN",  # Solar irradiance W/m²
    "T2M",                 # Temperature at 2m (°C)
    "WS10M",               # Wind speed at 10m (m/s)
    "RH2M",                # Relative humidity at 2m (%)
    "CLOUD_AMT",           # Cloud amount (%)
    "PRECTOTCORR",         # Precipitation corrected (mm/hr)
]

OUTPUT_DIR = "data/raw"
CSV_PATH = os.path.join(OUTPUT_DIR, "nasa_real_data_tn_2023_2025.csv")
JSON_RAW_PATH = os.path.join(OUTPUT_DIR, "nasa_raw_response.json")
METADATA_PATH = os.path.join(OUTPUT_DIR, "dataset_metadata.json")

SOLAR_CAPACITY_MW = 850      # Tamil Nadu installed solar capacity (MW)
SOLAR_EFFICIENCY = 0.85      # Panel + system efficiency
GRID_CAPACITY_MW = 15000     # TANGEDCO grid capacity (MW)

MAX_RETRIES = 3
RETRY_BACKOFF = [1, 2, 4]    # Exponential backoff (seconds)
REQUEST_TIMEOUT = 30         # Seconds

EXPECTED_ROWS = 17544        # 365×24 (2023) + 366×24 (2024) + 31×24 (Jan 2025)
EXPECTED_COLUMNS = 24

np.random.seed(42)           # Reproducibility


# ─────────────────────────────────────────────────────────────────────────────
# PART 1: DOWNLOAD NASA DATA
# ─────────────────────────────────────────────────────────────────────────────

def download_nasa_data() -> dict:
    """
    Download hourly weather data from NASA POWER API with retry logic.
    Returns the raw JSON response as a dict.
    """
    print("\n" + "=" * 65)
    print("  PART 1: DOWNLOADING REAL WEATHER DATA FROM NASA POWER API")
    print("=" * 65)
    print(f"  Location  : Ramanathapuram, Tamil Nadu ({LATITUDE}N, {LONGITUDE}E)")
    print(f"  Date Range: {START_DATE} -> {END_DATE}")
    print(f"  Parameters: {', '.join(PARAMETERS)}")
    print("=" * 65)

    params = {
        "parameters": ",".join(PARAMETERS),
        "community": COMMUNITY,
        "longitude": LONGITUDE,
        "latitude": LATITUDE,
        "start": START_DATE,
        "end": END_DATE,
        "format": "JSON",
    }

    for attempt in range(MAX_RETRIES):
        try:
            print(f"\nDownloading NASA data... (attempt {attempt + 1}/{MAX_RETRIES})")
            response = requests.get(
                NASA_API_URL,
                params=params,
                timeout=REQUEST_TIMEOUT,
            )
            response.raise_for_status()

            data = response.json()

            # Validate that expected keys exist
            if "properties" not in data or "parameter" not in data.get("properties", {}):
                raise ValueError(
                    "Unexpected NASA API response structure. "
                    f"Keys found: {list(data.keys())}"
                )

            print(f"  [OK] NASA API request successful (HTTP {response.status_code})")
            print(f"  [OK] Response size: {len(response.content) / 1024:.1f} KB")
            return data

        except requests.exceptions.Timeout:
            print(f"  [FAIL] Request timed out after {REQUEST_TIMEOUT}s")
        except requests.exceptions.HTTPError as e:
            print(f"  [FAIL] HTTP error: {e}")
        except requests.exceptions.ConnectionError as e:
            print(f"  [FAIL] Connection error: {e}")
        except json.JSONDecodeError as e:
            print(f"  [FAIL] JSON parse error: {e}")
        except ValueError as e:
            print(f"  [FAIL] Validation error: {e}")

        if attempt < MAX_RETRIES - 1:
            wait = RETRY_BACKOFF[attempt]
            print(f"  Retrying in {wait}s...")
            time.sleep(wait)

    print("\n[FAIL] All NASA API attempts failed. Exiting.")
    sys.exit(1)


def save_raw_response(data: dict) -> None:
    """Save the raw NASA JSON response as a backup."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    with open(JSON_RAW_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print(f"  [OK] Raw response saved to {JSON_RAW_PATH}")


def parse_nasa_response(data: dict) -> pd.DataFrame:
    """
    Parse the NASA POWER API JSON response into a tidy DataFrame
    with one row per hour and columns for each parameter.
    """
    print("\nProcessing weather data...")

    parameters = data["properties"]["parameter"]

    # Each parameter dict is keyed by "YYYYMMDDTHH" -> value
    # Build a combined dict: {timestamp_str: {param: value, ...}}
    records = {}
    for param_name, hourly_values in tqdm(
        parameters.items(), desc="  Parsing parameters", unit="param"
    ):
        for ts_str, value in hourly_values.items():
            if ts_str not in records:
                records[ts_str] = {}
            records[ts_str][param_name] = value

    # Convert to DataFrame
    df = pd.DataFrame.from_dict(records, orient="index")
    df.index.name = "ts_raw"
    df = df.sort_index()

    # Parse timestamps: NASA format is "YYYYMMDDTHH" (e.g., "20230101T00")
    def parse_ts(s: str) -> datetime:
        # Handle both "YYYYMMDDTHH" and "YYYYMMDDHH" formats
        s = s.replace("T", "")
        return datetime.strptime(s, "%Y%m%d%H")

    print("  Parsing timestamps...")
    df.index = [parse_ts(s) for s in tqdm(df.index, desc="  Timestamps", unit="row")]
    df.index = pd.DatetimeIndex(df.index)

    # Rename columns to readable names
    rename_map = {
        "ALLSKY_SFC_SW_DWN": "nasa_irradiance",
        "T2M": "nasa_temperature",
        "WS10M": "nasa_wind_ms",
        "RH2M": "nasa_humidity",
        "CLOUD_AMT": "nasa_cloud",
        "PRECTOTCORR": "nasa_precip",
    }
    df.rename(columns=rename_map, inplace=True)

    # NASA uses -999 as fill value — replace with NaN then forward-fill
    for col in df.columns:
        df[col] = pd.to_numeric(df[col], errors="coerce")
        df[col] = df[col].replace(-999, np.nan)
        df[col] = df[col].replace(-999.0, np.nan)

    nan_count_before = df.isna().sum().sum()
    if nan_count_before > 0:
        print(f"  Found {nan_count_before} missing values -> forward-filling...")
        df.ffill(inplace=True)
        df.bfill(inplace=True)   # back-fill any leading NaNs

    print(f"  [OK] Parsed {len(df):,} hourly records")
    print(f"  [OK] Date range: {df.index[0]} -> {df.index[-1]}")
    return df


# ─────────────────────────────────────────────────────────────────────────────
# PART 2: PROCESS & GENERATE ALL 24 COLUMNS
# ─────────────────────────────────────────────────────────────────────────────

def calculate_solar_generation(irradiance: pd.Series, hour: pd.Series) -> pd.Series:
    """Calculate solar generation (MW) from irradiance and time of day."""
    solar = (irradiance / 1000.0) * SOLAR_CAPACITY_MW * SOLAR_EFFICIENCY
    # Nighttime: no generation before 6 AM or after 6 PM
    solar = solar.where((hour >= 6) & (hour <= 18), other=0.0)
    return solar.clip(lower=0.0)


def simulate_battery_soc(solar: pd.Series) -> pd.Series:
    """Simulate battery state-of-charge (%) based on solar generation."""
    soc = np.empty(len(solar))
    soc[0] = 50.0
    for i in range(1, len(solar)):
        prev = soc[i - 1]
        if solar.iloc[i] > 400:
            prev += 0.5
        elif solar.iloc[i] < 200:
            prev -= 0.3
        soc[i] = np.clip(prev, 20.0, 100.0)
    return pd.Series(soc, index=solar.index)


def simulate_panel_angle(hour: pd.Series) -> pd.Series:
    """Calculate optimal panel tilt angle based on time of day."""
    angle = 15.0 + 10.0 * np.sin((hour - 12.0) * np.pi / 12.0)
    noise = np.random.uniform(-2, 2, len(hour))
    return (angle + noise).clip(-5.0, 30.0)


def simulate_grid_load(hour: pd.Series, month: pd.Series) -> pd.Series:
    """Simulate Tamil Nadu (TANGEDCO) grid demand (MW)."""
    base = 14000.0
    daily = 2000.0 * np.sin((hour - 18.0) * np.pi / 12.0)
    # +1000 MW in summer (March-June)
    seasonal = np.where(month.isin([3, 4, 5, 6]), 1000.0, 0.0)
    noise = np.random.uniform(-500, 500, len(hour))
    load = base + daily + seasonal + noise
    return pd.Series(load, index=hour.index).clip(12000.0, 18000.0)


def simulate_grid_frequency(solar: pd.Series, grid_load: pd.Series) -> pd.Series:
    """Simulate grid frequency (Hz) based on supply-demand balance."""
    # Simplified thermal baseload assumption: 10,000 MW constant
    thermal_mw = 10000.0
    total_supply = solar + thermal_mw
    freq = np.where(
        total_supply > grid_load,
        50.0 + np.random.uniform(0, 0.05, len(solar)),
        50.0 - np.random.uniform(0, 0.05, len(solar)),
    )
    return pd.Series(freq, index=solar.index).clip(49.9, 50.1)


def calculate_excess_solar(solar: pd.Series, grid_load: pd.Series, hour: pd.Series) -> pd.Series:
    """Calculate excess solar that would be curtailed (MW)."""
    available_headroom = GRID_CAPACITY_MW - grid_load
    excess = (solar - available_headroom).clip(lower=0.0)
    # Only during daytime
    excess = excess.where((hour >= 6) & (hour <= 18), other=0.0)
    return excess


def calculate_deficit_risk(cloud: pd.Series, solar: pd.Series) -> pd.Series:
    """Detect cloud-induced solar ramp-down events."""
    cloud_diff = cloud.diff().fillna(0.0)
    solar_diff = solar.diff().fillna(0.0)
    risk = ((cloud_diff > 30) & (solar_diff < -100)).astype(int)
    return risk


def simulate_random_walk_battery(n: int, start: float = 50.0) -> np.ndarray:
    """Random walk battery SoC (20-100%)."""
    steps = np.random.uniform(-2.0, 2.0, n)
    soc = np.empty(n)
    soc[0] = start
    for i in range(1, n):
        soc[i] = np.clip(soc[i - 1] + steps[i], 20.0, 100.0)
    return soc


def build_dataset(nasa_df: pd.DataFrame) -> pd.DataFrame:
    """
    Build the complete 24-column dataset from NASA weather data.
    """
    print("\nCalculating solar generation...")

    n = len(nasa_df)
    hour = pd.Series(nasa_df.index.hour, index=nasa_df.index)
    month = pd.Series(nasa_df.index.month, index=nasa_df.index)

    df = pd.DataFrame(index=nasa_df.index)

    # ── Column 1: timestamp ──────────────────────────────────────────────────
    df["timestamp"] = nasa_df.index.strftime("%Y-%m-%d %H:%M:%S")

    # ── Column 2: irradiance_w_m2 ────────────────────────────────────────────
    df["irradiance_w_m2"] = nasa_df["nasa_irradiance"].clip(0.0, 1000.0)

    # ── Column 3: solar_generation_mw ────────────────────────────────────────
    df["solar_generation_mw"] = calculate_solar_generation(df["irradiance_w_m2"], hour)

    # ── Column 4: cloud_cover_percent ────────────────────────────────────────
    df["cloud_cover_percent"] = nasa_df["nasa_cloud"].clip(0.0, 100.0)

    # ── Column 5: temperature_c ──────────────────────────────────────────────
    df["temperature_c"] = nasa_df["nasa_temperature"].clip(15.0, 50.0)

    # ── Column 6: wind_speed_kmh ─────────────────────────────────────────────
    wind_kmh = nasa_df["nasa_wind_ms"] * 3.6
    wind_noise = np.random.uniform(-2, 2, n)
    df["wind_speed_kmh"] = (wind_kmh + wind_noise).clip(5.0, 30.0)

    # ── Column 7: battery_soc_percent ────────────────────────────────────────
    df["battery_soc_percent"] = simulate_battery_soc(df["solar_generation_mw"])

    # ── Column 8: panel_angle_deg ────────────────────────────────────────────
    df["panel_angle_deg"] = simulate_panel_angle(hour)

    # ── Column 9: inverter_throttle_percent ──────────────────────────────────
    throttle = np.where(df["solar_generation_mw"] > 700,
                        np.random.uniform(95, 98, n), 100.0)
    throttle_noise = np.random.uniform(-2, 2, n)
    df["inverter_throttle_percent"] = (throttle + throttle_noise).clip(80.0, 100.0)

    # ── Column 10: grid_load_mw ──────────────────────────────────────────────
    print("Simulating grid and factory data...")
    df["grid_load_mw"] = simulate_grid_load(hour, month)

    # ── Column 11: grid_frequency_hz ─────────────────────────────────────────
    df["grid_frequency_hz"] = simulate_grid_frequency(
        df["solar_generation_mw"], df["grid_load_mw"]
    )

    # ── Column 13: excess_solar_mw (needed before curtailment_risk) ──────────
    df["excess_solar_mw"] = calculate_excess_solar(
        df["solar_generation_mw"], df["grid_load_mw"], hour
    )

    # ── Column 12: curtailment_risk ──────────────────────────────────────────
    daytime_mask = (hour >= 6) & (hour <= 18)
    df["curtailment_risk"] = ((df["excess_solar_mw"] > 0) & daytime_mask).astype(int)

    # ── Column 14: deficit_risk ──────────────────────────────────────────────
    df["deficit_risk"] = calculate_deficit_risk(
        df["cloud_cover_percent"], df["solar_generation_mw"]
    )

    # ── Column 15: solar_drop_mw ─────────────────────────────────────────────
    drops = np.where(
        df["deficit_risk"] == 1,
        np.random.uniform(100, 300, n),
        0.0,
    )
    df["solar_drop_mw"] = drops

    # ── Columns 16-18: Factory loads ─────────────────────────────────────────
    # Factory 1: Textile (base 120 MW)
    f1 = 120.0 + 20.0 * np.sin((hour - 14.0) * np.pi / 12.0) + np.random.uniform(-10, 10, n)
    df["factory_1_load_mw"] = pd.Series(f1.values, index=nasa_df.index).clip(50.0, 200.0)

    # Factory 2: Dairy (base 80 MW)
    f2 = 80.0 + 15.0 * np.sin((hour - 10.0) * np.pi / 12.0) + np.random.uniform(-8, 8, n)
    df["factory_2_load_mw"] = pd.Series(f2.values, index=nasa_df.index).clip(50.0, 200.0)

    # Factory 3: Cold Storage (base 150 MW, more constant)
    f3 = 150.0 + 10.0 * np.sin((hour - 12.0) * np.pi / 12.0) + np.random.uniform(-5, 5, n)
    df["factory_3_load_mw"] = pd.Series(f3.values, index=nasa_df.index).clip(50.0, 200.0)

    # ── Columns 19-21: Factory flexible loads ────────────────────────────────
    # Factory 1: Textile — higher during daytime (6 AM – 6 PM)
    f1_flex = np.where(
        (hour >= 6) & (hour <= 18),
        np.random.uniform(30, 50, n),
        np.random.uniform(20, 35, n),
    )
    df["factory_1_flexible_mw"] = pd.Series(f1_flex, index=nasa_df.index).clip(20.0, 50.0)

    # Factory 2: Dairy — higher during morning (6 AM – 12 PM)
    f2_flex = np.where(
        (hour >= 6) & (hour <= 12),
        np.random.uniform(30, 45, n),
        np.random.uniform(20, 35, n),
    )
    df["factory_2_flexible_mw"] = pd.Series(f2_flex, index=nasa_df.index).clip(20.0, 50.0)

    # Factory 3: Cold Storage — higher flexibility (can overcool)
    f3_flex = np.random.uniform(25, 50, n)
    df["factory_3_flexible_mw"] = pd.Series(f3_flex, index=nasa_df.index).clip(20.0, 50.0)

    # ── Columns 22-24: Factory battery SoC ───────────────────────────────────
    df["factory_1_battery_soc"] = simulate_random_walk_battery(n, start=50.0)
    df["factory_2_battery_soc"] = simulate_random_walk_battery(n, start=55.0)
    df["factory_3_battery_soc"] = simulate_random_walk_battery(n, start=45.0)

    # ── Final column ordering (exactly 24 columns) ───────────────────────────
    ordered_columns = [
        "timestamp",
        "irradiance_w_m2",
        "solar_generation_mw",
        "cloud_cover_percent",
        "temperature_c",
        "wind_speed_kmh",
        "battery_soc_percent",
        "panel_angle_deg",
        "inverter_throttle_percent",
        "grid_load_mw",
        "grid_frequency_hz",
        "curtailment_risk",
        "excess_solar_mw",
        "deficit_risk",
        "solar_drop_mw",
        "factory_1_load_mw",
        "factory_2_load_mw",
        "factory_3_load_mw",
        "factory_1_flexible_mw",
        "factory_2_flexible_mw",
        "factory_3_flexible_mw",
        "factory_1_battery_soc",
        "factory_2_battery_soc",
        "factory_3_battery_soc",
    ]
    df = df[ordered_columns]

    print(f"  [OK] Dataset built: {len(df):,} rows x {len(df.columns)} columns")
    return df


# ─────────────────────────────────────────────────────────────────────────────
# PART 3 & 4: VALIDATE, SAVE, AND PRINT SUMMARY
# ─────────────────────────────────────────────────────────────────────────────

def validate_dataset(df: pd.DataFrame) -> None:
    """Validate dataset against expected ranges and completeness."""
    print("\n" + "=" * 65)
    print("  DATA QUALITY VALIDATION")
    print("=" * 65)

    errors = []

    # Row count
    if len(df) != EXPECTED_ROWS:
        errors.append(
            f"Row count mismatch: expected {EXPECTED_ROWS}, got {len(df)}"
        )
    else:
        print(f"  [OK] Row count: {len(df):,} (expected {EXPECTED_ROWS:,})")

    # Column count
    if len(df.columns) != EXPECTED_COLUMNS:
        errors.append(
            f"Column count mismatch: expected {EXPECTED_COLUMNS}, got {len(df.columns)}"
        )
    else:
        print(f"  [OK] Column count: {len(df.columns)} (expected {EXPECTED_COLUMNS})")

    # No NaN values
    total_nan = df.isna().sum().sum()
    if total_nan > 0:
        errors.append(f"NaN values found: {total_nan}")
    else:
        print(f"  [OK] Missing values: 0 (clean dataset)")

    # Timestamp continuity
    ts = pd.to_datetime(df["timestamp"])
    gaps = ts.diff().dropna()
    expected_gap = pd.Timedelta("1H")
    bad_gaps = (gaps != expected_gap).sum()
    if bad_gaps > 0:
        errors.append(f"Timestamp gaps: {bad_gaps} irregular intervals")
    else:
        print(f"  [OK] Timestamps: continuous hourly (no gaps)")

    # Binary columns
    for col in ["curtailment_risk", "deficit_risk"]:
        unique = set(df[col].unique())
        if not unique.issubset({0, 1}):
            errors.append(f"{col} has non-binary values: {unique}")
        else:
            print(f"  [OK] {col}: binary (0/1)")

    # Non-negative solar
    neg_solar = (df["solar_generation_mw"] < 0).sum()
    if neg_solar > 0:
        errors.append(f"Negative solar_generation_mw: {neg_solar} rows")
    else:
        print(f"  [OK] solar_generation_mw: no negative values")

    # Nighttime solar = 0
    ts_parsed = pd.to_datetime(df["timestamp"])
    night_mask = (ts_parsed.dt.hour < 6) | (ts_parsed.dt.hour > 18)
    night_solar = df.loc[night_mask, "solar_generation_mw"]
    nonzero_night = (night_solar > 0).sum()
    if nonzero_night > 0:
        errors.append(f"Non-zero solar at night: {nonzero_night} rows")
    else:
        print(f"  [OK] Nighttime solar: all zero (correct)")

    # Range checks
    range_checks = {
        "irradiance_w_m2":           (0, 1000),
        "cloud_cover_percent":       (0, 100),
        "temperature_c":             (15, 50),
        "wind_speed_kmh":            (5, 30),
        "battery_soc_percent":       (20, 100),
        "panel_angle_deg":           (-5, 30),
        "inverter_throttle_percent": (80, 100),
        "grid_load_mw":              (12000, 18000),
        "grid_frequency_hz":         (49.9, 50.1),
        "factory_1_load_mw":         (50, 200),
        "factory_2_load_mw":         (50, 200),
        "factory_3_load_mw":         (50, 200),
    }
    all_in_range = True
    for col, (lo, hi) in range_checks.items():
        out = ((df[col] < lo) | (df[col] > hi)).sum()
        if out > 0:
            errors.append(f"{col} has {out} values outside [{lo}, {hi}]")
            all_in_range = False
    if all_in_range:
        print(f"  [OK] All numeric columns within valid ranges")

    if errors:
        print("\n  [WARN] VALIDATION WARNINGS:")
        for e in errors:
            print(f"    - {e}")
    else:
        print("\n  [OK] All validation checks passed!")


def print_summary(df: pd.DataFrame) -> dict:
    """Print detailed summary statistics and return metadata dict."""
    print("\n" + "=" * 65)
    print("  DATASET SUMMARY STATISTICS")
    print("=" * 65)

    ts = pd.to_datetime(df["timestamp"])

    # Basic info
    print(f"\n  Total rows      : {len(df):,}")
    print(f"  Total columns   : {len(df.columns)}")
    print(f"  First timestamp : {ts.iloc[0]}")
    print(f"  Last timestamp  : {ts.iloc[-1]}")

    # Missing values
    total_nan = df.isna().sum().sum()
    print(f"\n  Missing values  : {total_nan} (across all columns)")

    # Solar generation statistics
    solar = df["solar_generation_mw"]
    print(f"\n  -- Solar Generation --")
    print(f"  Mean   : {solar.mean():.1f} MW")
    print(f"  Min    : {solar.min():.1f} MW")
    print(f"  Max    : {solar.max():.1f} MW")

    daytime_mask = (ts.dt.hour >= 6) & (ts.dt.hour <= 18)
    solar_by_hour = df.loc[daytime_mask].copy()
    solar_by_hour["hour"] = ts[daytime_mask].dt.hour
    peak_hour = solar_by_hour.groupby("hour")["solar_generation_mw"].mean().idxmax()
    print(f"  Peak hour       : {peak_hour}:00 (should be ~12-13)")

    # Curtailment statistics
    curtailed = df[df["curtailment_risk"] == 1]
    daytime_rows = df[daytime_mask]
    curtailment_rate = len(curtailed) / max(len(daytime_rows), 1) * 100

    print(f"\n  -- Curtailment Statistics --")
    print(f"  Total curtailment events  : {len(curtailed):,}")
    print(f"  Curtailment rate          : {curtailment_rate:.1f}% of daytime hours")
    if len(curtailed) > 0:
        print(f"  Avg excess_solar_mw       : {curtailed['excess_solar_mw'].mean():.1f} MW")

    # Deficit statistics
    deficit = df[df["deficit_risk"] == 1]
    deficit_rate = len(deficit) / max(len(df), 1) * 100

    print(f"\n  -- Deficit Statistics --")
    print(f"  Total deficit events      : {len(deficit):,}")
    print(f"  Deficit rate              : {deficit_rate:.1f}% of all hours")
    if len(deficit) > 0:
        print(f"  Avg solar_drop_mw         : {deficit['solar_drop_mw'].mean():.1f} MW")

    # Missing values per column
    print(f"\n  -- Missing Values Per Column --")
    nan_per_col = df.isna().sum()
    has_nan = nan_per_col[nan_per_col > 0]
    if len(has_nan) == 0:
        print("  All columns: 0 missing values (0.0%)")
    else:
        for col, count in has_nan.items():
            print(f"  {col}: {count} ({count/len(df)*100:.1f}%)")

    # Sample rows
    print(f"\n  -- First 5 Rows --")
    display_cols = ["timestamp", "irradiance_w_m2", "solar_generation_mw",
                    "cloud_cover_percent", "temperature_c"]
    print(df[display_cols].head(5).to_string(index=False))

    print(f"\n  -- Last 5 Rows --")
    print(df[display_cols].tail(5).to_string(index=False))

    # Return metadata
    return {
        "source": "NASA POWER API",
        "location": f"Ramanathapuram, Tamil Nadu ({LATITUDE}N, {LONGITUDE}E)",
        "date_range": "2023-01-01 to 2025-01-31",
        "total_rows": len(df),
        "columns": len(df.columns),
        "curtailment_rate": round(curtailment_rate, 2),
        "deficit_rate": round(deficit_rate, 2),
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }


def save_outputs(df: pd.DataFrame, metadata: dict) -> None:
    """Save the CSV dataset and metadata JSON to disk."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    # Save CSV
    print(f"\nSaving to CSV...")
    df.to_csv(CSV_PATH, index=False)
    file_size_mb = os.path.getsize(CSV_PATH) / (1024 * 1024)
    print(f"  [OK] Success! Data saved to {CSV_PATH} ({file_size_mb:.1f} MB)")

    # Save metadata JSON
    with open(METADATA_PATH, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)
    print(f"  [OK] Metadata saved to {METADATA_PATH}")


# ─────────────────────────────────────────────────────────────────────────────
# MAIN ENTRY POINT
# ─────────────────────────────────────────────────────────────────────────────

def main():
    print("\n" + "#" * 65)
    print("  NASA POWER API - Solar Curtailment Dataset Generator")
    print("  Tamil Nadu, India  |  2023-2025  |  Hourly Resolution")
    print("#" * 65)

    # Part 1: Download raw NASA data
    raw_data = download_nasa_data()
    save_raw_response(raw_data)

    # Part 1b: Parse the API response into a DataFrame
    nasa_df = parse_nasa_response(raw_data)

    # Part 2: Build the full 24-column dataset
    dataset = build_dataset(nasa_df)

    # Part 3 & 4: Validate + print summary
    validate_dataset(dataset)
    metadata = print_summary(dataset)

    # Part 4: Save outputs
    save_outputs(dataset, metadata)

    print("\n" + "#" * 65)
    print("  PIPELINE COMPLETE")
    print(f"  Dataset : {CSV_PATH}")
    print(f"  Metadata: {METADATA_PATH}")
    print(f"  Raw JSON: {JSON_RAW_PATH}")
    print("#" * 65 + "\n")


if __name__ == "__main__":
    main()
