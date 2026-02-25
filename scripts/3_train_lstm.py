"""
Training Script — Multi-Task LSTM Solar Curtailment Predictor
Tamil Nadu Solar Grid, India  |  2023–2025

Loads the chronologically-split, preprocessed data produced by
scripts/2_preprocess_data.py, trains a MultiTaskLSTM, and saves the
best checkpoint to data/models/lstm_best.pth.

Usage (from project root)
-------------------------
    python scripts/3_train_lstm.py

Outputs
-------
    data/models/lstm_best.pth       — best model checkpoint
    data/models/training_history.json — per-epoch loss and accuracy curves
    data/logs/training.log          — plain-text log of the training run
"""

import json
import sys
import time
from datetime import datetime
from pathlib import Path

# ── Add project root to sys.path so backend can be imported ─────────────────
PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))

import torch
from torch.utils.data import DataLoader

from backend.app.models.lstm_predictor import (
    INPUT_FEATURES,
    SEQUENCE_LENGTH,
    TARGET_FEATURES,
    LSTMTrainer,
    MultiTaskLSTM,
    SolarDataset,
)

# ─────────────────────────────────────────────────────────────────────────────
# CONFIGURATION
# ─────────────────────────────────────────────────────────────────────────────

# Data paths
PROCESSED_DIR  = PROJECT_ROOT / "data" / "processed"
TRAIN_CSV      = PROCESSED_DIR / "train.csv"
VAL_CSV        = PROCESSED_DIR / "val.csv"
SCALER_JSON    = PROCESSED_DIR / "scaler_params.json"

# Output paths
MODELS_DIR     = PROJECT_ROOT / "data" / "models"
LOGS_DIR       = PROJECT_ROOT / "data" / "logs"
MODEL_PATH     = MODELS_DIR / "lstm_best.pth"
HISTORY_PATH   = MODELS_DIR / "training_history.json"
LOG_PATH       = LOGS_DIR   / "training.log"

# Training hyper-parameters
BATCH_SIZE     = 64
MAX_EPOCHS     = 50
LEARNING_RATE  = 1e-3
EARLY_STOP_PAT = 5
BCE_WEIGHT     = 1.0
MSE_WEIGHT     = 0.1

# DataLoader workers (0 = single-process, safe on Windows)
NUM_WORKERS    = 0

# Accuracy target to flag in output
TARGET_ACC_PCT = 87.0


# ─────────────────────────────────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────────────────────────────────

class Tee:
    """
    Duplicate stdout writes to a log file so the console output is also
    persisted without needing a logger library.
    """
    def __init__(self, filepath: Path) -> None:
        filepath.parent.mkdir(parents=True, exist_ok=True)
        self._file   = open(filepath, "w", encoding="utf-8")
        self._stdout = sys.stdout

    def write(self, data: str) -> None:
        self._stdout.write(data)
        self._file.write(data)

    def flush(self) -> None:
        self._stdout.flush()
        self._file.flush()

    def close(self) -> None:
        self._file.close()


def pick_device() -> torch.device:
    """Choose CUDA if available, else MPS (Apple Silicon), else CPU."""
    if torch.cuda.is_available():
        dev = torch.device("cuda")
        name = torch.cuda.get_device_name(0)
    elif hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        dev  = torch.device("mps")
        name = "Apple MPS"
    else:
        dev  = torch.device("cpu")
        name = "CPU"
    print(f"  Device: {dev}  ({name})")
    return dev


def validate_input_files() -> None:
    """Raise a clear error if any required file is missing."""
    required = {
        "train.csv":         TRAIN_CSV,
        "val.csv":           VAL_CSV,
        "scaler_params.json": SCALER_JSON,
    }
    missing = [name for name, path in required.items() if not path.exists()]
    if missing:
        raise FileNotFoundError(
            f"Required files not found: {missing}\n"
            f"Run scripts/2_preprocess_data.py first."
        )


def print_dataset_stats(
    train_ds: SolarDataset,
    val_ds:   SolarDataset,
) -> None:
    """Print dataset sizes and class-balance statistics."""
    train_bal = train_ds.class_balance()
    val_bal   = val_ds.class_balance()

    print(f"\n  -- Dataset Statistics --")
    print(f"  Train samples  : {len(train_ds):,}  "
          f"(curtailment={train_bal['curtailment_rate']*100:.1f}%  "
          f"deficit={train_bal['deficit_rate']*100:.1f}%)")
    print(f"  Val samples    : {len(val_ds):,}  "
          f"(curtailment={val_bal['curtailment_rate']*100:.1f}%  "
          f"deficit={val_bal['deficit_rate']*100:.1f}%)")
    print(f"  Sequence length: {SEQUENCE_LENGTH} hours")
    print(f"  Input features : {len(INPUT_FEATURES)} — {INPUT_FEATURES}")
    print(f"  Target outputs : {len(TARGET_FEATURES)} — {TARGET_FEATURES}")


def save_training_history(history: dict, path: Path) -> None:
    """Persist training history to JSON for later plotting."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(history, f, indent=2)
    print(f"  [OK] Training history saved to {path}")


def print_final_report(history: dict, elapsed_sec: float) -> None:
    """Print a concise final training report."""
    n_epochs   = len(history["train_loss"])
    best_epoch = int(history["val_loss"].index(min(history["val_loss"]))) + 1
    best_loss  = min(history["val_loss"])
    best_curt  = max(history["val_curtailment_acc"])
    best_def   = max(history["val_deficit_acc"])

    print(f"\n{'=' * 65}")
    print(f"  TRAINING REPORT")
    print(f"{'=' * 65}")
    print(f"  Total epochs trained  : {n_epochs}")
    print(f"  Best epoch            : {best_epoch}")
    print(f"  Best val loss         : {best_loss:.4f}")
    print(f"  Best curtailment acc  : {best_curt:.1f}%"
          f"  {'[OK >87%]' if best_curt >= TARGET_ACC_PCT else '[below target]'}")
    print(f"  Best deficit acc      : {best_def:.1f}%"
          f"  {'[OK >87%]' if best_def  >= TARGET_ACC_PCT else '[below target]'}")
    print(f"  Total training time   : {elapsed_sec/60:.1f} min")
    print(f"  Model checkpoint      : {MODEL_PATH}")

    print(f"\n  -- Last 5 Epochs --")
    header = (
        f"  {'Epoch':>5}  {'Train Loss':>10}  {'Val Loss':>8}  "
        f"{'Curt Acc':>9}  {'Def Acc':>8}"
    )
    print(header)
    print("  " + "-" * 60)
    for i in range(max(0, n_epochs - 5), n_epochs):
        print(
            f"  {i+1:>5}  {history['train_loss'][i]:>10.4f}  "
            f"{history['val_loss'][i]:>8.4f}  "
            f"{history['val_curtailment_acc'][i]:>8.1f}%  "
            f"{history['val_deficit_acc'][i]:>7.1f}%"
        )


# ─────────────────────────────────────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────────────────────────────────────

def main() -> None:
    # ── Tee stdout to log file ────────────────────────────────────────────────
    tee = Tee(LOG_PATH)
    sys.stdout = tee   # type: ignore[assignment]

    try:
        run_start = time.time()

        print("\n" + "#" * 65)
        print("  Multi-Task LSTM — Solar Curtailment Predictor")
        print("  Tamil Nadu Solar Grid  |  2023-2025  |  Training Run")
        print(f"  Started: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
        print("#" * 65)

        # ── 1. Validate inputs ────────────────────────────────────────────────
        print("\nValidating input files...")
        validate_input_files()
        print("  [OK] All required files found")

        # ── 2. Select device ──────────────────────────────────────────────────
        print("\nSelecting compute device...")
        device = pick_device()

        # ── 3. Build datasets ─────────────────────────────────────────────────
        print("\nLoading datasets...")
        print(f"  Train CSV : {TRAIN_CSV}")
        print(f"  Val CSV   : {VAL_CSV}")
        print(f"  Scaler    : {SCALER_JSON}")

        # normalize=False because processed CSVs are already z-score normalised
        train_ds = SolarDataset(TRAIN_CSV, SCALER_JSON, normalize=False)
        val_ds   = SolarDataset(VAL_CSV,   SCALER_JSON, normalize=False)

        print(f"  [OK] Train dataset: {len(train_ds):,} sequences")
        print(f"  [OK] Val dataset  : {len(val_ds):,} sequences")
        print_dataset_stats(train_ds, val_ds)

        # ── 4. Build DataLoaders ──────────────────────────────────────────────
        print("\nCreating DataLoaders...")

        # For time-series sequences we CAN shuffle training because each
        # (window, target) pair is self-contained (no inter-sample dependency).
        # Shuffling improves generalisation and prevents order-induced bias.
        train_loader = DataLoader(
            train_ds,
            batch_size  = BATCH_SIZE,
            shuffle     = True,
            num_workers = NUM_WORKERS,
            pin_memory  = device.type == "cuda",
            drop_last   = False,
        )
        val_loader = DataLoader(
            val_ds,
            batch_size  = BATCH_SIZE * 2,    # larger batch for inference speed
            shuffle     = False,
            num_workers = NUM_WORKERS,
            pin_memory  = device.type == "cuda",
        )
        print(f"  [OK] Train loader : {len(train_loader)} batches × {BATCH_SIZE}")
        print(f"  [OK] Val loader   : {len(val_loader)} batches × {BATCH_SIZE * 2}")

        # ── 5. Build model ────────────────────────────────────────────────────
        print("\nBuilding MultiTaskLSTM...")
        model = MultiTaskLSTM(
            input_size  = len(INPUT_FEATURES),   # 7
            hidden_size = 128,
            num_layers  = 2,
            dropout     = 0.3,
            shared_dim  = 64,
        )
        print(f"  [OK] Model architecture:")
        print(f"       LSTM       : {model.num_layers} layers × {model.hidden_size} hidden")
        print(f"       Shared FC  : {model.hidden_size} → 64 (ReLU)")
        print(f"       Heads      : curtailment (sigmoid), excess_mw (linear),")
        print(f"                    deficit (sigmoid), drop_mw (linear)")
        print(f"       Parameters : {model.count_parameters():,} trainable")

        # ── 6. Build trainer ──────────────────────────────────────────────────
        print("\nInitialising trainer...")
        trainer = LSTMTrainer(
            model      = model,
            device     = device,
            lr         = LEARNING_RATE,
            patience   = EARLY_STOP_PAT,
            bce_weight = BCE_WEIGHT,
            mse_weight = MSE_WEIGHT,
        )
        print(f"  [OK] Optimizer     : Adam (lr={LEARNING_RATE})")
        print(f"  [OK] Scheduler     : ReduceLROnPlateau (factor=0.5, patience=3)")
        print(f"  [OK] Loss weights  : BCE×{BCE_WEIGHT}  MSE×{MSE_WEIGHT}")
        print(f"  [OK] Early stop    : patience={EARLY_STOP_PAT} epochs")
        print(f"  [OK] Grad clipping : max_norm=1.0")

        # ── 7. Create output directories ──────────────────────────────────────
        MODELS_DIR.mkdir(parents=True, exist_ok=True)
        LOGS_DIR.mkdir(parents=True, exist_ok=True)

        # ── 8. Train ──────────────────────────────────────────────────────────
        history = trainer.train(
            train_loader = train_loader,
            val_loader   = val_loader,
            epochs       = MAX_EPOCHS,
            model_path   = MODEL_PATH,
        )

        # ── 9. Save training history ──────────────────────────────────────────
        save_training_history(history, HISTORY_PATH)

        # ── 10. Final report ──────────────────────────────────────────────────
        elapsed = time.time() - run_start
        print_final_report(history, elapsed)

        print(f"\n  Log saved to : {LOG_PATH}")
        print("\n" + "#" * 65)
        print("  Training pipeline complete. Model is ready for inference.")
        print("#" * 65 + "\n")

    finally:
        sys.stdout = tee._stdout  # type: ignore[attr-defined]
        tee.close()


if __name__ == "__main__":
    main()
