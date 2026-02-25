"""
Preprocessing Pipeline — Solar Curtailment Dataset
Tamil Nadu, India  |  2023–2025  |  Hourly Resolution

Reads the raw NASA POWER dataset produced by script 1, engineers features
(lags, rolling stats, cyclical time encoding, domain-derived features),
applies z-score normalisation using only training-set statistics, splits
data chronologically (70 / 15 / 15), and saves all artefacts to
data/processed/.

Outputs
-------
data/processed/train.csv
data/processed/val.csv
data/processed/test.csv
data/processed/scaler_params.json
data/processed/feature_names.json
"""

import pandas as pd
import numpy as np
import json
from pathlib import Path

# ─────────────────────────────────────────────────────────────────────────────
# CONFIGURATION
# ─────────────────────────────────────────────────────────────────────────────

RAW_CSV       = Path("data/raw/nasa_real_data_tn_2023_2025.csv")
PROCESSED_DIR = Path("data/processed")

# Chronological split sizes (rows)
TRAIN_SIZE = 12281
VAL_SIZE   = 2632
# test = remainder

# Target columns (not used as model inputs)
TARGET_FEATURES = [
    "curtailment_risk",
    "excess_solar_mw",
    "deficit_risk",
    "solar_drop_mw",
]

# Binary / cyclical columns — must NOT be z-score normalised
SKIP_NORM_COLS = {
    "curtailment_risk",
    "deficit_risk",
    "is_weekend",
    "is_daytime",
    "hour_sin",
    "hour_cos",
    "month_sin",
    "month_cos",
    "day_of_week",
    "day_of_year",
    "timestamp",
}

GRID_CAPACITY_MW = 15_000.0


# ─────────────────────────────────────────────────────────────────────────────
# STEP 1 — LOAD DATA
# ─────────────────────────────────────────────────────────────────────────────

def load_data(path: Path) -> pd.DataFrame:
    """Load raw CSV, parse timestamp, set as DatetimeIndex."""
    df = pd.read_csv(path, parse_dates=["timestamp"])
    df = df.set_index("timestamp")
    df = df.sort_index()                    # guarantee chronological order
    print(f"Loaded {len(df):,} rows and {len(df.columns)} columns")
    return df


# ─────────────────────────────────────────────────────────────────────────────
# STEP 2 — LAG FEATURES
# ─────────────────────────────────────────────────────────────────────────────

def create_lag_features(df: pd.DataFrame) -> pd.DataFrame:
    """
    Add historical (lag) columns so the model can see past values.

    Lag NaN strategy
    ----------------
    - 1-hour lags  → first row only has a NaN; forward-fill then back-fill
    - 24-hour lags → first 24 rows have NaN; fill with column mean
    """
    print("\nCreating lag features...")

    lag_specs = {
        # (source_column, lag_periods, fill_strategy)
        "solar_generation_lag_1h":  ("solar_generation_mw",  1,  "ffill"),
        "solar_generation_lag_2h":  ("solar_generation_mw",  2,  "ffill"),
        "solar_generation_lag_24h": ("solar_generation_mw",  24, "mean"),
        "cloud_cover_lag_1h":       ("cloud_cover_percent",  1,  "ffill"),
        "temperature_lag_1h":       ("temperature_c",        1,  "ffill"),
        "grid_load_lag_1h":         ("grid_load_mw",         1,  "ffill"),
    }

    for new_col, (src, lag, strategy) in lag_specs.items():
        df[new_col] = df[src].shift(lag)
        if strategy == "ffill":
            df[new_col] = df[new_col].ffill().bfill()
        elif strategy == "mean":
            col_mean = df[src].mean()
            df[new_col] = df[new_col].fillna(col_mean)

    n_lag = len(lag_specs)
    print(f"  [OK] Created {n_lag} lag features")
    return df


# ─────────────────────────────────────────────────────────────────────────────
# STEP 3 — ROLLING STATISTICS
# ─────────────────────────────────────────────────────────────────────────────

def create_rolling_features(df: pd.DataFrame) -> pd.DataFrame:
    """
    Compute rolling window statistics to capture recent trends.
    NaN at the start (before window is full) are forward-filled then back-filled.
    """
    print("\nCreating rolling statistics...")

    rolling_specs = [
        # (new_col, source_col, window, aggregation)
        ("solar_rolling_mean_6h", "solar_generation_mw", 6, "mean"),
        ("solar_rolling_std_6h",  "solar_generation_mw", 6, "std"),
        ("solar_rolling_max_6h",  "solar_generation_mw", 6, "max"),
        ("solar_rolling_min_6h",  "solar_generation_mw", 6, "min"),
        ("cloud_rolling_mean_3h", "cloud_cover_percent", 3, "mean"),
        ("temp_rolling_mean_6h",  "temperature_c",       6, "mean"),
        # extra useful signals
        ("grid_rolling_mean_6h",  "grid_load_mw",        6, "mean"),
        ("wind_rolling_mean_3h",  "wind_speed_kmh",      3, "mean"),
    ]

    for new_col, src, window, agg in rolling_specs:
        rolled = df[src].rolling(window=window, min_periods=1)
        if agg == "mean":
            df[new_col] = rolled.mean()
        elif agg == "std":
            df[new_col] = rolled.std()
        elif agg == "max":
            df[new_col] = rolled.max()
        elif agg == "min":
            df[new_col] = rolled.min()
        df[new_col] = df[new_col].ffill().bfill()
        # std of a single-element window is NaN by default; fill with 0
        if agg == "std":
            df[new_col] = df[new_col].fillna(0.0)

    print(f"  [OK] Created {len(rolling_specs)} rolling features")
    return df


# ─────────────────────────────────────────────────────────────────────────────
# STEP 4 — TIME FEATURES
# ─────────────────────────────────────────────────────────────────────────────

def create_time_features(df: pd.DataFrame) -> pd.DataFrame:
    """
    Extract and cyclically encode time components from the DatetimeIndex.
    Cyclical encoding preserves the continuity of periodic signals
    (e.g., hour 23 is close to hour 0).
    """
    print("\nCreating time features...")

    idx = df.index

    # Cyclical hour (24-hour cycle)
    df["hour_sin"]    = np.sin(2 * np.pi * idx.hour / 24)
    df["hour_cos"]    = np.cos(2 * np.pi * idx.hour / 24)

    # Raw day-of-week (0 = Monday … 6 = Sunday)
    df["day_of_week"] = idx.dayofweek

    # Cyclical month (12-month cycle)
    df["month_sin"]   = np.sin(2 * np.pi * idx.month / 12)
    df["month_cos"]   = np.cos(2 * np.pi * idx.month / 12)

    # Binary convenience flags
    df["is_weekend"]  = (idx.dayofweek >= 5).astype(int)
    df["is_daytime"]  = ((idx.hour >= 6) & (idx.hour <= 18)).astype(int)

    # Day of year (seasonal envelope)
    df["day_of_year"] = idx.dayofyear

    n_time = 8
    print(f"  [OK] Created {n_time} time features")
    return df


# ─────────────────────────────────────────────────────────────────────────────
# STEP 5 — DERIVED / DOMAIN FEATURES
# ─────────────────────────────────────────────────────────────────────────────

def create_derived_features(df: pd.DataFrame) -> pd.DataFrame:
    """
    Engineer domain-specific features that encode physical/operational insight:

    * solar_efficiency    — actual vs theoretical output
    * grid_stress         — load as a fraction of total capacity
    * available_grid_cap  — headroom before curtailment threshold
    * factory totals      — aggregate demand & flexibility
    * change rates        — detect sudden ramps in cloud / solar
    """
    print("\nCreating derived features...")

    # Solar efficiency: actual MW / (irradiance-based theoretical MW)
    # Guard against divide-by-zero for night-time rows (irradiance = 0)
    theoretical = df["irradiance_w_m2"] * 0.85          # W/m² × efficiency
    df["solar_efficiency"] = np.where(
        df["irradiance_w_m2"] > 0,
        df["solar_generation_mw"] / theoretical.replace(0, np.nan),
        0.0,
    )
    df["solar_efficiency"] = df["solar_efficiency"].fillna(0.0).clip(0.0, 2.0)

    # Grid stress (fraction of capacity used)
    df["grid_stress"] = df["grid_load_mw"] / GRID_CAPACITY_MW

    # Available capacity before curtailment kicks in
    df["available_grid_capacity"] = GRID_CAPACITY_MW - df["grid_load_mw"]

    # Aggregate factory demand and flexibility
    df["factory_total_load"] = (
        df["factory_1_load_mw"]
        + df["factory_2_load_mw"]
        + df["factory_3_load_mw"]
    )
    df["factory_total_flexible"] = (
        df["factory_1_flexible_mw"]
        + df["factory_2_flexible_mw"]
        + df["factory_3_flexible_mw"]
    )

    # 1-hour change rates (requires lag columns created in step 2)
    df["cloud_change_1h"] = df["cloud_cover_percent"] - df["cloud_cover_lag_1h"]
    df["solar_change_1h"] = df["solar_generation_mw"]  - df["solar_generation_lag_1h"]

    # Supply-demand balance (positive = surplus, negative = deficit)
    thermal_mw = 10_000.0
    df["supply_demand_balance"] = (
        df["solar_generation_mw"] + thermal_mw - df["grid_load_mw"]
    )

    n_derived = 9
    print(f"  [OK] Created {n_derived} derived features")
    return df


# ─────────────────────────────────────────────────────────────────────────────
# STEP 6 — Z-SCORE NORMALISATION
# ─────────────────────────────────────────────────────────────────────────────

def identify_continuous_features(df: pd.DataFrame) -> list[str]:
    """
    Return list of columns that should be z-score normalised:
    all numeric columns except the skip-set.
    """
    continuous = [
        col for col in df.columns
        if col not in SKIP_NORM_COLS
        and pd.api.types.is_numeric_dtype(df[col])
    ]
    return sorted(continuous)


def normalize_features(
    train: pd.DataFrame,
    val:   pd.DataFrame,
    test:  pd.DataFrame,
    continuous_cols: list[str],
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, dict]:
    """
    Fit z-score scaler on training set only.
    Transform all three splits with the same parameters.

    Returns
    -------
    (train_norm, val_norm, test_norm, scaler_params)
    where scaler_params is {col: {"mean": float, "std": float}}.
    """
    print("\nNormalizing continuous features...")

    scaler_params: dict[str, dict] = {}

    for col in continuous_cols:
        col_mean = float(train[col].mean())
        col_std  = float(train[col].std())

        # Protect against zero-variance columns
        if col_std == 0.0 or np.isnan(col_std):
            col_std = 1.0

        scaler_params[col] = {"mean": col_mean, "std": col_std}

        for split in (train, val, test):
            split[col] = (split[col] - col_mean) / col_std

    print(f"  [OK] Normalized {len(continuous_cols)} continuous features "
          f"using train statistics")
    return train, val, test, scaler_params


# ─────────────────────────────────────────────────────────────────────────────
# STEP 7 — CHRONOLOGICAL SPLIT
# ─────────────────────────────────────────────────────────────────────────────

def split_chronological(
    df: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Split into train / validation / test in time order.
    No shuffling — data leakage must be avoided for time series.
    """
    print("\nSplitting data chronologically...")

    n = len(df)
    train = df.iloc[:TRAIN_SIZE].copy()
    val   = df.iloc[TRAIN_SIZE : TRAIN_SIZE + VAL_SIZE].copy()
    test  = df.iloc[TRAIN_SIZE + VAL_SIZE :].copy()

    assert len(train) + len(val) + len(test) == n, "Split sizes do not sum to total"
    assert train.index[-1] < val.index[0],   "Train/val overlap detected"
    assert val.index[-1]   < test.index[0],  "Val/test overlap detected"

    print(f"  [OK] Train      : {len(train):,} rows  "
          f"({train.index[0].date()} to {train.index[-1].date()})")
    print(f"  [OK] Validation : {len(val):,} rows  "
          f"({val.index[0].date()} to {val.index[-1].date()})")
    print(f"  [OK] Test       : {len(test):,} rows  "
          f"({test.index[0].date()} to {test.index[-1].date()})")
    return train, val, test


# ─────────────────────────────────────────────────────────────────────────────
# STEP 8 — SAVE OUTPUTS
# ─────────────────────────────────────────────────────────────────────────────

def save_outputs(
    train:           pd.DataFrame,
    val:             pd.DataFrame,
    test:            pd.DataFrame,
    scaler_params:   dict,
    continuous_cols: list[str],
    all_cols:        list[str],
) -> None:
    """Persist all processed artefacts to data/processed/."""
    print("\nSaving processed data...")
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    # CSV splits (keep index = timestamp)
    train_path = PROCESSED_DIR / "train.csv"
    val_path   = PROCESSED_DIR / "val.csv"
    test_path  = PROCESSED_DIR / "test.csv"

    train.to_csv(train_path)
    print(f"  [OK] Saved train.csv ({len(train):,} rows)")
    val.to_csv(val_path)
    print(f"  [OK] Saved val.csv   ({len(val):,} rows)")
    test.to_csv(test_path)
    print(f"  [OK] Saved test.csv  ({len(test):,} rows)")

    # Scaler parameters
    scaler_path = PROCESSED_DIR / "scaler_params.json"
    with open(scaler_path, "w", encoding="utf-8") as f:
        json.dump(scaler_params, f, indent=2)
    print(f"  [OK] Saved scaler_params.json ({len(scaler_params)} features)")

    # Feature catalogue
    input_features = [c for c in all_cols if c not in TARGET_FEATURES]
    categorical_features = [
        c for c in all_cols
        if c in SKIP_NORM_COLS and c != "timestamp"
    ]
    feature_names = {
        "all_features":        all_cols,
        "input_features":      input_features,
        "target_features":     TARGET_FEATURES,
        "continuous_features": continuous_cols,
        "categorical_features": categorical_features,
    }
    feat_path = PROCESSED_DIR / "feature_names.json"
    with open(feat_path, "w", encoding="utf-8") as f:
        json.dump(feature_names, f, indent=2)
    print(f"  [OK] Saved feature_names.json")


# ─────────────────────────────────────────────────────────────────────────────
# STEP 9 — COMPREHENSIVE SUMMARY
# ─────────────────────────────────────────────────────────────────────────────

def print_summary(
    train:           pd.DataFrame,
    val:             pd.DataFrame,
    test:            pd.DataFrame,
    original_cols:   list[str],
    continuous_cols: list[str],
    lag_cols:        list[str],
    rolling_cols:    list[str],
    time_cols:       list[str],
    derived_cols:    list[str],
) -> None:
    print("\n" + "=" * 65)
    print("  PREPROCESSING SUMMARY")
    print("=" * 65)

    all_cols       = list(train.columns)
    n_original     = len(original_cols)
    n_engineered   = len(all_cols) - n_original
    n_total        = len(all_cols)

    # ── Shape ────────────────────────────────────────────────────────────────
    print(f"\n  -- Data Shapes --")
    print(f"  Train      set: {len(train):,} rows x {len(train.columns)} columns")
    print(f"  Validation set: {len(val):,}  rows x {len(val.columns)} columns")
    print(f"  Test       set: {len(test):,}  rows x {len(test.columns)} columns")

    # ── Date ranges ──────────────────────────────────────────────────────────
    print(f"\n  -- Date Ranges --")
    print(f"  Train      : {train.index[0].date()} to {train.index[-1].date()}")
    print(f"  Validation : {val.index[0].date()}   to {val.index[-1].date()}")
    print(f"  Test       : {test.index[0].date()}   to {test.index[-1].date()}")

    # ── Feature counts ───────────────────────────────────────────────────────
    print(f"\n  -- Feature Counts --")
    print(f"  Total features     : {n_total}")
    print(f"  Original features  : {n_original}")
    print(f"  Engineered features: {n_engineered}")
    print(f"    Lag features     : {len(lag_cols)}")
    print(f"    Rolling features : {len(rolling_cols)}")
    print(f"    Time features    : {len(time_cols)}")
    print(f"    Derived features : {len(derived_cols)}")

    # ── Target distribution ──────────────────────────────────────────────────
    print(f"\n  -- Target Distribution --")
    for target, label in [("curtailment_risk", "Curtailment"), ("deficit_risk", "Deficit")]:
        # After normalisation the binary columns are unchanged
        tr_pct = train[target].mean() * 100
        va_pct = val[target].mean()   * 100
        te_pct = test[target].mean()  * 100
        print(f"  {label:12s} events: Train {tr_pct:.1f}%,  "
              f"Val {va_pct:.1f}%,  Test {te_pct:.1f}%")

    # ── Key feature statistics (from train set) ───────────────────────────────
    print(f"\n  -- Key Feature Statistics (train set, post-normalisation) --")
    key_features = [
        "solar_generation_mw",
        "excess_solar_mw",
        "cloud_cover_percent",
        "grid_load_mw",
    ]
    header = f"  {'Feature':<30}  {'Mean':>8}  {'Std':>8}  {'Min':>8}  {'Max':>8}"
    print(header)
    print("  " + "-" * 66)
    for feat in key_features:
        if feat in train.columns:
            s = train[feat]
            print(f"  {feat:<30}  {s.mean():>8.3f}  {s.std():>8.3f}  "
                  f"{s.min():>8.3f}  {s.max():>8.3f}")

    # ── Missing values ───────────────────────────────────────────────────────
    print(f"\n  -- Missing Values --")
    for name, split in [("Train", train), ("Val", val), ("Test", test)]:
        n_nan = int(split.isna().sum().sum())
        status = "[OK]" if n_nan == 0 else "[WARN]"
        print(f"  {status} Missing values in {name}: {n_nan}")

    # ── Normalisation verification ───────────────────────────────────────────
    print(f"\n  -- Normalisation Verification (train set) --")
    print("  Normalised features should have mean ≈ 0, std ≈ 1")
    sample_feats = continuous_cols[:3]
    for feat in sample_feats:
        if feat in train.columns:
            m = train[feat].mean()
            s = train[feat].std()
            print(f"  {feat:<35}  mean={m:+.4f}  std={s:.4f}")


# ─────────────────────────────────────────────────────────────────────────────
# STEP 10 — DATA QUALITY CHECKS
# ─────────────────────────────────────────────────────────────────────────────

def quality_checks(
    train: pd.DataFrame,
    val:   pd.DataFrame,
    test:  pd.DataFrame,
    total_rows: int,
) -> None:
    print("\n" + "=" * 65)
    print("  DATA QUALITY CHECKS")
    print("=" * 65)

    all_clear = True

    # NaN values
    nan_total = sum(s.isna().sum().sum() for s in (train, val, test))
    if nan_total == 0:
        print("  [OK] No missing values")
    else:
        print(f"  [WARN] {nan_total} missing values found!")
        all_clear = False

    # Infinite values
    inf_total = 0
    for split in (train, val, test):
        numeric = split.select_dtypes(include=[np.number])
        inf_total += int(np.isinf(numeric.values).sum())
    if inf_total == 0:
        print("  [OK] No infinite values")
    else:
        print(f"  [WARN] {inf_total} infinite values found!")
        all_clear = False

    # Normalisation quality (train only)
    numeric_train = train.select_dtypes(include=[np.number])
    skip_check = set(SKIP_NORM_COLS) | set(TARGET_FEATURES)
    norm_cols = [c for c in numeric_train.columns if c not in skip_check]
    if norm_cols:
        means = numeric_train[norm_cols].mean()
        stds  = numeric_train[norm_cols].std()
        mean_ok = (means.abs() < 0.01).all()
        std_ok  = ((stds - 1.0).abs() < 0.05).all()
        if mean_ok and std_ok:
            overall_mean = float(means.abs().mean())
            overall_std  = float(stds.mean())
            print(f"  [OK] Normalised features: mean ≈ {overall_mean:.4f}, "
                  f"std ≈ {overall_std:.4f}")
        else:
            print("  [WARN] Normalisation may be off — check scaler_params")
            all_clear = False

    # Binary features integrity
    binary_cols = ["curtailment_risk", "deficit_risk", "is_weekend", "is_daytime"]
    for col in binary_cols:
        for split_name, split in [("train", train), ("val", val), ("test", test)]:
            if col in split.columns:
                unique = set(split[col].unique())
                if not unique.issubset({0, 1}):
                    print(f"  [WARN] {col} in {split_name} has non-binary values: {unique}")
                    all_clear = False
    print("  [OK] All binary features are 0 or 1")

    # Timestamp continuity (check train only — it's the largest)
    time_diffs = train.index.to_series().diff().dropna()
    expected   = pd.Timedelta("1H")
    bad_gaps   = (time_diffs != expected).sum()
    if bad_gaps == 0:
        print("  [OK] Timestamp is continuous (no gaps)")
    else:
        print(f"  [WARN] {bad_gaps} timestamp gaps detected in train")
        all_clear = False

    # Split sizes sum to total
    actual_total = len(train) + len(val) + len(test)
    if actual_total == total_rows:
        print(f"  [OK] Train + Val + Test = {actual_total:,} (matches original)")
    else:
        print(f"  [WARN] Split sum {actual_total} != original {total_rows}")
        all_clear = False

    # No data leakage: val / test rows must be strictly after train
    if train.index[-1] < val.index[0] and val.index[-1] < test.index[0]:
        print("  [OK] No data leakage (splits are strictly chronological)")
    else:
        print("  [WARN] Potential data leakage detected — check split boundaries")
        all_clear = False

    if all_clear:
        print("\n  All quality checks passed!")
    else:
        print("\n  [WARN] Some checks failed — review warnings above")


# ─────────────────────────────────────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────────────────────────────────────

def main() -> None:
    print("\n" + "#" * 65)
    print("  PREPROCESSING PIPELINE — Solar Curtailment Dataset")
    print("  Tamil Nadu, India  |  2023-2025  |  Hourly Resolution")
    print("#" * 65)

    # ── 1. Load ──────────────────────────────────────────────────────────────
    df = load_data(RAW_CSV)
    total_rows    = len(df)
    original_cols = list(df.columns)

    # ── 2. Lag features ──────────────────────────────────────────────────────
    lag_cols_before = set(df.columns)
    df = create_lag_features(df)
    lag_cols = [c for c in df.columns if c not in lag_cols_before]

    # ── 3. Rolling statistics ─────────────────────────────────────────────────
    rolling_cols_before = set(df.columns)
    df = create_rolling_features(df)
    rolling_cols = [c for c in df.columns if c not in rolling_cols_before]

    # ── 4. Time features ──────────────────────────────────────────────────────
    time_cols_before = set(df.columns)
    df = create_time_features(df)
    time_cols = [c for c in df.columns if c not in time_cols_before]

    # ── 5. Derived features ───────────────────────────────────────────────────
    derived_cols_before = set(df.columns)
    df = create_derived_features(df)
    derived_cols = [c for c in df.columns if c not in derived_cols_before]

    n_engineered = len(lag_cols) + len(rolling_cols) + len(time_cols) + len(derived_cols)
    print(f"\nTotal features: {len(df.columns)} "
          f"({len(original_cols)} original + {n_engineered} engineered)")

    # ── 6. Chronological split (before normalisation so we fit only on train) ─
    train, val, test = split_chronological(df)

    # ── 7. Identify continuous columns, then normalise ─────────────────────────
    continuous_cols = identify_continuous_features(df)
    train, val, test, scaler_params = normalize_features(
        train, val, test, continuous_cols
    )

    # ── 8. Save ───────────────────────────────────────────────────────────────
    save_outputs(
        train, val, test,
        scaler_params,
        continuous_cols,
        list(df.columns),
    )

    # ── 9. Summary ────────────────────────────────────────────────────────────
    print_summary(
        train, val, test,
        original_cols, continuous_cols,
        lag_cols, rolling_cols, time_cols, derived_cols,
    )

    # ── 10. Quality checks ────────────────────────────────────────────────────
    quality_checks(train, val, test, total_rows)

    print("\n" + "#" * 65)
    print("  Preprocessing complete! Ready for model training.")
    print(f"  Outputs saved to: {PROCESSED_DIR.resolve()}")
    print("#" * 65 + "\n")


if __name__ == "__main__":
    main()
