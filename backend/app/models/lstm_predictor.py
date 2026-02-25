"""
Multi-Task LSTM — Solar Curtailment Predictor
Tamil Nadu Solar Grid, India

Predicts 4 targets 30 minutes ahead from the last 24 hours of sensor data:
  1. curtailment_risk   — binary  (sigmoid classifier)
  2. excess_solar_mw   — MW that will be curtailed (linear regressor)
  3. deficit_risk       — binary  (sigmoid classifier)
  4. solar_drop_mw     — MW lost to clouds (linear regressor)

Architecture
────────────
  Input  : (batch, seq_len=24, n_features=7)
  LSTM   : 2 layers, 128 hidden units, dropout=0.3
  Shared : Linear(128 → 64) → ReLU → Dropout(0.3)
  Heads  :
      curtailment_classifier → Linear(64, 1) → Sigmoid
      excess_regressor       → Linear(64, 1)
      deficit_classifier     → Linear(64, 1) → Sigmoid
      drop_regressor         → Linear(64, 1)

Classes
───────
  SolarDataset   — PyTorch Dataset (sliding 24-hour windows)
  MultiTaskLSTM  — nn.Module (shared LSTM + 4 task heads)
  LSTMTrainer    — training loop, validation, early stopping, checkpointing
"""

import copy
import json
import math
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader
from tqdm import tqdm

# ─────────────────────────────────────────────────────────────────────────────
# CONSTANTS
# ─────────────────────────────────────────────────────────────────────────────

# The 7 core sensor / grid features used as model inputs
INPUT_FEATURES: list[str] = [
    "solar_generation_mw",
    "cloud_cover_percent",
    "temperature_c",
    "wind_speed_kmh",
    "grid_load_mw",
    "battery_soc_percent",
    "irradiance_w_m2",
]

# The 4 prediction targets (in column order inside the target tensor)
TARGET_FEATURES: list[str] = [
    "curtailment_risk",   # index 0 — binary
    "excess_solar_mw",   # index 1 — continuous
    "deficit_risk",      # index 2 — binary
    "solar_drop_mw",     # index 3 — continuous
]

SEQUENCE_LENGTH: int = 24   # 24-hour lookback window
INPUT_SIZE:      int = len(INPUT_FEATURES)   # 7


# ─────────────────────────────────────────────────────────────────────────────
# CLASS 1: SolarDataset
# ─────────────────────────────────────────────────────────────────────────────

class SolarDataset(Dataset):
    """
    Sliding-window PyTorch Dataset for solar curtailment prediction.

    Each sample is:
        sequence : FloatTensor  (seq_len, n_input_features)   ← last 24 h
        target   : FloatTensor  (4,)
                   [curtailment_risk, excess_solar_mw, deficit_risk, solar_drop_mw]

    Parameters
    ----------
    csv_path        : Path to a processed split CSV (train / val / test).
                      The timestamp column is expected to be the first column
                      or the index.
    scaler_path     : Path to scaler_params.json (from preprocessing step 2).
    sequence_length : Number of past hourly rows to use as input (default 24).
    normalize       : If True, apply z-score using scaler_params on-the-fly.
                      Set False (default) when loading already-normalised CSVs
                      produced by scripts/2_preprocess_data.py.
                      Set True when passing raw (unnormalised) data at inference.
    """

    def __init__(
        self,
        csv_path:        str | Path,
        scaler_path:     str | Path,
        sequence_length: int  = SEQUENCE_LENGTH,
        normalize:       bool = False,
    ) -> None:
        self.sequence_length = sequence_length
        self.normalize       = normalize

        # ── Load scaler parameters ───────────────────────────────────────────
        with open(scaler_path, "r", encoding="utf-8") as f:
            self.scaler_params: dict[str, dict] = json.load(f)

        # ── Load CSV ─────────────────────────────────────────────────────────
        df = pd.read_csv(csv_path, engine="python")
        df = df.sort_index()

        # Verify required columns are present
        missing_in  = [c for c in INPUT_FEATURES  if c not in df.columns]
        missing_tgt = [c for c in TARGET_FEATURES if c not in df.columns]
        if missing_in or missing_tgt:
            raise ValueError(
                f"Missing columns — inputs: {missing_in}, targets: {missing_tgt}"
            )

        # ── Extract arrays ────────────────────────────────────────────────────
        input_arr  = df[INPUT_FEATURES].values.astype(np.float32)
        target_arr = df[TARGET_FEATURES].values.astype(np.float32)

        # ── Optional on-the-fly normalisation (for raw inference data) ────────
        if normalize:
            for i, feat in enumerate(INPUT_FEATURES):
                if feat in self.scaler_params:
                    mu  = float(self.scaler_params[feat]["mean"])
                    std = float(self.scaler_params[feat]["std"]) or 1.0
                    input_arr[:, i] = (input_arr[:, i] - mu) / std

        self.input_arr  = input_arr    # (N, 7)
        self.target_arr = target_arr   # (N, 4)
        self.n_samples  = len(df) - sequence_length

        if self.n_samples <= 0:
            raise ValueError(
                f"Not enough rows ({len(df)}) for seq_len={sequence_length}"
            )

    # ── Dataset protocol ─────────────────────────────────────────────────────

    def __len__(self) -> int:
        return self.n_samples

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        """
        Returns
        -------
        sequence : (seq_len, 7)   — input window
        target   : (4,)           — labels for the next time-step
        """
        seq_end  = idx + self.sequence_length
        sequence = self.input_arr[idx : seq_end]     # (24, 7)
        target   = self.target_arr[seq_end]           # (4,)
        return torch.from_numpy(sequence), torch.from_numpy(target)

    # ── Class-balance helper (used by trainer for logging) ────────────────────

    def class_balance(self) -> dict[str, float]:
        """Return positive-class rate for each binary target."""
        targets = self.target_arr[self.sequence_length :]   # align with samples
        return {
            "curtailment_rate": float(targets[:, 0].mean()),
            "deficit_rate":     float(targets[:, 2].mean()),
        }


# ─────────────────────────────────────────────────────────────────────────────
# CLASS 2: MultiTaskLSTM
# ─────────────────────────────────────────────────────────────────────────────

class MultiTaskLSTM(nn.Module):
    """
    Shared-LSTM backbone with four task-specific output heads.

    Parameters
    ----------
    input_size  : number of input features (default 7)
    hidden_size : LSTM hidden units per layer (default 128)
    num_layers  : stacked LSTM layers (default 2)
    dropout     : dropout probability in LSTM + shared FC (default 0.3)
    shared_dim  : width of the shared fully-connected layer (default 64)
    """

    def __init__(
        self,
        input_size:  int   = INPUT_SIZE,
        hidden_size: int   = 128,
        num_layers:  int   = 2,
        dropout:     float = 0.3,
        shared_dim:  int   = 64,
    ) -> None:
        super().__init__()

        self.input_size  = input_size
        self.hidden_size = hidden_size
        self.num_layers  = num_layers

        # ── Shared LSTM backbone ─────────────────────────────────────────────
        # dropout is applied *between* LSTM layers (needs num_layers > 1)
        self.lstm = nn.LSTM(
            input_size  = input_size,
            hidden_size = hidden_size,
            num_layers  = num_layers,
            dropout     = dropout if num_layers > 1 else 0.0,
            batch_first = True,
        )

        # ── Shared fully-connected transition layer ───────────────────────────
        self.shared_fc = nn.Sequential(
            nn.Linear(hidden_size, shared_dim),
            nn.ReLU(),
            nn.Dropout(dropout),
        )

        # ── Task-specific heads ───────────────────────────────────────────────
        # Head 1: curtailment risk (binary — sigmoid output)
        self.curtailment_classifier = nn.Sequential(
            nn.Linear(shared_dim, 1),
            nn.Sigmoid(),
        )
        # Head 2: excess solar MW (regression — linear output)
        self.excess_regressor = nn.Linear(shared_dim, 1)

        # Head 3: deficit risk (binary — sigmoid output)
        self.deficit_classifier = nn.Sequential(
            nn.Linear(shared_dim, 1),
            nn.Sigmoid(),
        )
        # Head 4: solar drop MW (regression — linear output)
        self.drop_regressor = nn.Linear(shared_dim, 1)

        self._init_weights()

    # ── Weight initialisation ─────────────────────────────────────────────────

    def _init_weights(self) -> None:
        """
        Xavier uniform for linear layers.
        Orthogonal for LSTM recurrent weights.
        Forget-gate bias initialised to 1 (reduces vanishing gradient risk).
        """
        for name, param in self.lstm.named_parameters():
            if "weight_ih" in name:
                nn.init.xavier_uniform_(param.data)
            elif "weight_hh" in name:
                nn.init.orthogonal_(param.data)
            elif "bias" in name:
                param.data.zero_()
                # Forget-gate slice = [n/4, n/2]
                n = param.size(0)
                param.data[n // 4 : n // 2].fill_(1.0)

        for module in (
            self.shared_fc,
            self.curtailment_classifier,
            self.deficit_classifier,
        ):
            for layer in module:
                if isinstance(layer, nn.Linear):
                    nn.init.xavier_uniform_(layer.weight)
                    nn.init.zeros_(layer.bias)

        for linear in (self.excess_regressor, self.drop_regressor):
            nn.init.xavier_uniform_(linear.weight)
            nn.init.zeros_(linear.bias)

    # ── Forward pass ─────────────────────────────────────────────────────────

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        """
        Parameters
        ----------
        x : (batch_size, seq_len, input_size)

        Returns
        -------
        dict with four tensors, each shaped (batch_size, 1):
            "curtailment"  — probability [0, 1]
            "excess_mw"    — regression output
            "deficit"      — probability [0, 1]
            "drop_mw"      — regression output
        """
        # Run LSTM; take the output at the final time-step
        lstm_out, _   = self.lstm(x)          # (batch, seq_len, hidden)
        last_step      = lstm_out[:, -1, :]   # (batch, hidden)

        # Shared representation
        shared = self.shared_fc(last_step)    # (batch, shared_dim)

        return {
            "curtailment": self.curtailment_classifier(shared),  # (batch, 1)
            "excess_mw":   self.excess_regressor(shared),        # (batch, 1)
            "deficit":     self.deficit_classifier(shared),      # (batch, 1)
            "drop_mw":     self.drop_regressor(shared),          # (batch, 1)
        }

    # ── Inference helper ─────────────────────────────────────────────────────

    @torch.no_grad()
    def predict(
        self,
        x:         torch.Tensor,
        threshold: float = 0.5,
    ) -> dict[str, torch.Tensor]:
        """
        Convenience method for inference.
        Returns both probabilities and hard binary decisions for classifiers.

        Parameters
        ----------
        x         : (batch_size, seq_len, input_size)
        threshold : decision boundary for binary outputs (default 0.5)
        """
        self.eval()
        out = self.forward(x)
        return {
            "curtailment_prob": out["curtailment"],
            "curtailment_risk": (out["curtailment"] >= threshold).float(),
            "excess_solar_mw":  out["excess_mw"],
            "deficit_prob":     out["deficit"],
            "deficit_risk":     (out["deficit"] >= threshold).float(),
            "solar_drop_mw":    out["drop_mw"],
        }

    # ── Convenience ──────────────────────────────────────────────────────────

    def count_parameters(self) -> int:
        """Return total number of trainable parameters."""
        return sum(p.numel() for p in self.parameters() if p.requires_grad)


# ─────────────────────────────────────────────────────────────────────────────
# CLASS 3: LSTMTrainer
# ─────────────────────────────────────────────────────────────────────────────

class LSTMTrainer:
    """
    Full training lifecycle manager for MultiTaskLSTM.

    Features
    ────────
    - Multi-task loss: weighted BCELoss (classifiers) + MSELoss (regressors)
    - Adam optimiser + ReduceLROnPlateau scheduler
    - Gradient clipping (max_norm=1.0) to prevent exploding gradients
    - Early stopping with configurable patience; best weights auto-restored
    - Per-epoch tqdm progress bars
    - Curtailment & deficit accuracy tracked every epoch

    Parameters
    ----------
    model        : MultiTaskLSTM instance
    device       : torch.device (CPU or CUDA)
    lr           : learning rate (default 0.001)
    patience     : early-stopping patience in epochs (default 5)
    bce_weight   : loss weight for both BCE tasks (default 1.0)
    mse_weight   : loss weight for both MSE tasks (default 0.1)
                   Smaller than bce_weight because MSE values are on a
                   different scale (normalised MW vs binary [0,1]).
    """

    def __init__(
        self,
        model:      MultiTaskLSTM,
        device:     torch.device,
        lr:         float = 1e-3,
        patience:   int   = 5,
        bce_weight: float = 1.0,
        mse_weight: float = 0.1,
    ) -> None:
        self.model      = model.to(device)
        self.device     = device
        self.patience   = patience
        self.bce_weight = bce_weight
        self.mse_weight = mse_weight

        self.optimizer = torch.optim.Adam(model.parameters(), lr=lr)
        self.scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
            self.optimizer, mode="min", factor=0.5, patience=3
        )
        self.bce_loss = nn.BCELoss()
        self.mse_loss = nn.MSELoss()

        # Training history (one entry per epoch)
        self.history: dict[str, list[float]] = {
            "train_loss":          [],
            "val_loss":            [],
            "val_curtailment_acc": [],
            "val_deficit_acc":     [],
        }

        # Early-stopping state
        self._best_val_loss:      float         = math.inf
        self._epochs_no_improve:  int           = 0
        self._best_weights:       Optional[dict] = None

    # ── Loss computation ──────────────────────────────────────────────────────

    def _compute_loss(
        self,
        preds:   dict[str, torch.Tensor],
        targets: torch.Tensor,
    ) -> torch.Tensor:
        """
        Weighted sum of four task losses.

        targets column layout
        ─────────────────────
        [:, 0]  curtailment_risk  (binary)
        [:, 1]  excess_solar_mw  (continuous, normalised)
        [:, 2]  deficit_risk      (binary)
        [:, 3]  solar_drop_mw    (continuous, normalised)
        """
        t_curt = targets[:, 0:1]
        t_exc  = targets[:, 1:2]
        t_def  = targets[:, 2:3]
        t_drop = targets[:, 3:4]

        loss_curt = self.bce_loss(preds["curtailment"], t_curt)
        loss_exc  = self.mse_loss(preds["excess_mw"],   t_exc)
        loss_def  = self.bce_loss(preds["deficit"],     t_def)
        loss_drop = self.mse_loss(preds["drop_mw"],     t_drop)

        return (
            self.bce_weight * (loss_curt + loss_def)
            + self.mse_weight * (loss_exc + loss_drop)
        )

    # ── Single-epoch training pass ────────────────────────────────────────────

    def _train_epoch(
        self, loader: DataLoader, epoch: int, total_epochs: int
    ) -> float:
        """Run one full training epoch. Returns average batch loss."""
        self.model.train()
        total_loss = 0.0

        pbar = tqdm(
            loader,
            desc=f"  Epoch {epoch:>3}/{total_epochs} [train]",
            leave=False,
            unit="batch",
        )
        for seqs, targets in pbar:
            seqs    = seqs.to(self.device)
            targets = targets.to(self.device)

            self.optimizer.zero_grad()
            preds = self.model(seqs)
            loss  = self._compute_loss(preds, targets)
            loss.backward()

            # Clip gradients before stepping
            nn.utils.clip_grad_norm_(self.model.parameters(), max_norm=1.0)

            self.optimizer.step()
            total_loss += loss.item()
            pbar.set_postfix({"loss": f"{loss.item():.4f}"})

        return total_loss / len(loader)

    # ── Validation pass ───────────────────────────────────────────────────────

    def validate(
        self, loader: DataLoader
    ) -> tuple[float, float, float]:
        """
        Evaluate model on a DataLoader.

        Returns
        -------
        (val_loss, curtailment_accuracy_pct, deficit_accuracy_pct)
        """
        self.model.eval()
        total_loss   = 0.0
        curt_correct = 0
        def_correct  = 0
        n_total      = 0

        with torch.no_grad():
            for seqs, targets in loader:
                seqs    = seqs.to(self.device)
                targets = targets.to(self.device)

                preds = self.model(seqs)
                loss  = self._compute_loss(preds, targets)
                total_loss += loss.item()

                # Hard predictions (threshold = 0.5)
                curt_pred = (preds["curtailment"] >= 0.5).float()
                def_pred  = (preds["deficit"]     >= 0.5).float()

                curt_correct += (curt_pred == targets[:, 0:1]).sum().item()
                def_correct  += (def_pred  == targets[:, 2:3]).sum().item()
                n_total      += targets.size(0)

        val_loss = total_loss / len(loader)
        curt_acc = curt_correct / n_total * 100.0
        def_acc  = def_correct  / n_total * 100.0
        return val_loss, curt_acc, def_acc

    # ── Full training loop ────────────────────────────────────────────────────

    def train(
        self,
        train_loader: DataLoader,
        val_loader:   DataLoader,
        epochs:       int           = 50,
        model_path:   Optional[Path] = None,
    ) -> dict[str, list[float]]:
        """
        Train the model for up to `epochs` epochs with early stopping.

        Parameters
        ----------
        train_loader : DataLoader for the training split
        val_loader   : DataLoader for the validation split
        epochs       : maximum training epochs (default 50)
        model_path   : if provided, best checkpoint is saved here each time
                       validation loss improves

        Returns
        -------
        history dict — train_loss, val_loss, val_curtailment_acc,
                       val_deficit_acc (one entry per epoch)
        """
        print(f"\n{'─' * 65}")
        print(f"  Training MultiTaskLSTM")
        print(f"  Device        : {self.device}")
        print(f"  Parameters    : {self.model.count_parameters():,}")
        print(f"  Max epochs    : {epochs}")
        print(f"  Early stopping: patience={self.patience}")
        print(f"  Loss weights  : BCE×{self.bce_weight}  MSE×{self.mse_weight}")
        print(f"{'─' * 65}")

        for epoch in range(1, epochs + 1):

            # ── Train one epoch ────────────────────────────────────────────────
            train_loss = self._train_epoch(train_loader, epoch, epochs)

            # ── Validate ───────────────────────────────────────────────────────
            val_loss, curt_acc, def_acc = self.validate(val_loader)

            # ── LR schedule ────────────────────────────────────────────────────
            self.scheduler.step(val_loss)
            current_lr = self.optimizer.param_groups[0]["lr"]

            # ── Record history ─────────────────────────────────────────────────
            self.history["train_loss"].append(train_loss)
            self.history["val_loss"].append(val_loss)
            self.history["val_curtailment_acc"].append(curt_acc)
            self.history["val_deficit_acc"].append(def_acc)

            # ── Print epoch summary ────────────────────────────────────────────
            target_mark = (
                " ✓" if curt_acc >= 87.0 and def_acc >= 87.0 else ""
            )
            print(
                f"  Epoch {epoch:>3}/{epochs}  "
                f"train={train_loss:.4f}  val={val_loss:.4f}  "
                f"curt_acc={curt_acc:.1f}%  def_acc={def_acc:.1f}%  "
                f"lr={current_lr:.6f}{target_mark}"
            )

            # ── Checkpoint if improved ─────────────────────────────────────────
            if val_loss < self._best_val_loss:
                self._best_val_loss     = val_loss
                self._epochs_no_improve = 0
                self._best_weights      = copy.deepcopy(self.model.state_dict())
                if model_path:
                    self.save_model(
                        model_path,
                        epoch    = epoch,
                        val_loss = val_loss,
                        curt_acc = curt_acc,
                        def_acc  = def_acc,
                    )
                    print(f"    [saved] Best model → {model_path}")
            else:
                self._epochs_no_improve += 1
                if self._epochs_no_improve >= self.patience:
                    print(
                        f"\n  Early stopping at epoch {epoch} "
                        f"(no improvement for {self.patience} epochs)"
                    )
                    break

        # Restore best weights into the model
        if self._best_weights is not None:
            self.model.load_state_dict(self._best_weights)

        # Final summary
        best_curt = max(self.history["val_curtailment_acc"])
        best_def  = max(self.history["val_deficit_acc"])
        print(f"\n{'─' * 65}")
        print(f"  Training complete")
        print(f"  Best val_loss       : {self._best_val_loss:.4f}")
        print(f"  Best curtailment acc: {best_curt:.1f}%"
              f"  {'[OK >87%]' if best_curt >= 87.0 else '[below target]'}")
        print(f"  Best deficit acc    : {best_def:.1f}%"
              f"  {'[OK >87%]' if best_def  >= 87.0 else '[below target]'}")
        print(f"{'─' * 65}")

        return self.history

    # ── Persistence ───────────────────────────────────────────────────────────

    def save_model(
        self,
        path:     str | Path,
        *,
        epoch:    int   = 0,
        val_loss: float = 0.0,
        curt_acc: float = 0.0,
        def_acc:  float = 0.0,
    ) -> None:
        """
        Save a checkpoint containing:
          - model state dict
          - architecture config (so the model can be rebuilt without code)
          - optimizer state dict
          - training metadata (epoch, losses, accuracies, history)
        """
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)

        checkpoint = {
            "model_state_dict": self.model.state_dict(),
            "model_config": {
                "input_size":  self.model.input_size,
                "hidden_size": self.model.hidden_size,
                "num_layers":  self.model.num_layers,
            },
            "optimizer_state_dict": self.optimizer.state_dict(),
            "epoch":        epoch,
            "val_loss":     val_loss,
            "curt_acc":     curt_acc,
            "def_acc":      def_acc,
            "history":      self.history,
            "input_features": INPUT_FEATURES,
            "target_features": TARGET_FEATURES,
            "sequence_length": SEQUENCE_LENGTH,
        }
        torch.save(checkpoint, path)

    def load_model(self, path: str | Path) -> dict:
        """
        Load a checkpoint saved by save_model().
        Restores model weights, optimizer state, and training history.

        Returns
        -------
        Metadata dict (epoch, val_loss, accuracies, history).
        """
        path = Path(path)
        checkpoint = torch.load(path, map_location=self.device, weights_only=False)

        self.model.load_state_dict(checkpoint["model_state_dict"])
        self.optimizer.load_state_dict(checkpoint["optimizer_state_dict"])
        self.history = checkpoint.get("history", self.history)

        print(f"  [OK] Loaded checkpoint: {path}")
        print(
            f"       Epoch {checkpoint['epoch']}  "
            f"val_loss={checkpoint['val_loss']:.4f}  "
            f"curt_acc={checkpoint['curt_acc']:.1f}%  "
            f"def_acc={checkpoint['def_acc']:.1f}%"
        )
        return {
            k: v for k, v in checkpoint.items()
            if k not in ("model_state_dict", "optimizer_state_dict")
        }


# ─────────────────────────────────────────────────────────────────────────────
# CONVENIENCE: build a model from a saved checkpoint (no trainer needed)
# ─────────────────────────────────────────────────────────────────────────────

def load_model_from_checkpoint(
    path:   str | Path,
    device: torch.device | None = None,
) -> tuple[MultiTaskLSTM, dict]:
    """
    Rebuild a MultiTaskLSTM from a checkpoint file without needing an
    LSTMTrainer instance.  Useful for inference-only deployments.

    Returns
    -------
    (model, metadata_dict)
    """
    if device is None:
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    checkpoint = torch.load(path, map_location=device, weights_only=False)
    cfg  = checkpoint["model_config"]
    model = MultiTaskLSTM(
        input_size  = cfg.get("input_size",  INPUT_SIZE),
        hidden_size = cfg.get("hidden_size", 128),
        num_layers  = cfg.get("num_layers",  2),
    ).to(device)
    model.load_state_dict(checkpoint["model_state_dict"])
    model.eval()

    meta = {k: v for k, v in checkpoint.items()
            if k not in ("model_state_dict", "optimizer_state_dict")}
    return model, meta
