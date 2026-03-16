# SolarSync — AI-Powered Solar Curtailment Prevention Platform

> Preventing energy waste in Tamil Nadu's power grid using LSTM neural networks and Reinforcement Learning

[![React](https://img.shields.io/badge/React-19.2-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.109-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![PyTorch](https://img.shields.io/badge/PyTorch-2.2-EE4C2C?logo=pytorch&logoColor=white)](https://pytorch.org)
[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white)](https://python.org)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## Overview

**SolarSync** is a full-stack simulation and control platform that addresses one of renewable energy's most critical challenges: **solar curtailment** — the forced shutdown of solar farms when the grid cannot absorb excess power.

In Tamil Nadu, India, TANGEDCO curtails solar power during peak generation hours, wasting gigawatt-hours of clean energy annually. SolarSync predicts curtailment events **30 minutes in advance** using LSTM neural networks trained on 2 years of real NASA satellite weather data, then autonomously coordinates factories, battery storage, and a peer-to-peer energy marketplace to absorb the surplus before curtailment occurs.

---

## Key Features

| Feature | Description |
|---|---|
| **LSTM Curtailment Predictor** | Multi-task neural network forecasting curtailment risk, excess MW, deficit risk, and solar drop 30 min ahead |
| **PPO Reinforcement Learning Agent** | Proximal Policy Optimization controlling panel angles, inverter throttle, battery dispatch, and factory offers |
| **Physics-Based Simulators** | 850 MW solar farm, TANGEDCO 15,000 MW grid, 3 factory types, and battery storage — all physically modeled |
| **Real-Time WebSocket Streaming** | 1 Hz simulation state broadcast to all connected dashboard clients |
| **P2P Energy Marketplace** | Factories, wind farms, and the grid post and accept energy offers in real time |
| **Role-Based Access Control** | Solar Operator, Factory Manager, and Grid Manager roles with protected routes |
| **Comprehensive Audit Log** | Every user action timestamped and logged — exportable as CSV or JSON |
| **NASA POWER Data Pipeline** | 2-year (2023–2025) real hourly weather data for Ramanathapuram, Tamil Nadu |

---

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                      FRONTEND  (React 19)                    │
│                                                              │
│  Overview   Solar Plant   Factories   Storage   Marketplace  │
│  Dashboard  Controls      & Battery   Mgmt      P2P Trading  │
│                                                              │
│  Zustand: authStore | simulationStore | auditStore           │
│  SimulationContext — WebSocket + REST API layer              │
└────────────────────────────┬─────────────────────────────────┘
                             │  HTTP + WebSocket
┌────────────────────────────▼─────────────────────────────────┐
│                      BACKEND  (FastAPI)                      │
│                                                              │
│  Simulation Loop @ 1 Hz (60x real-time speed)               │
│  Weather → Solar → LSTM Predict → RL Action → Grid → Notify  │
│                                                              │
│  SolarFarm   Grid(TANGEDCO)   Factory x3   Battery           │
│  Simulator   Simulator        Simulators   Simulator         │
│                                                              │
│  LSTM Predictor (PyTorch 2.2)                                │
│  PPO RL Controller (Stable-Baselines3)                       │
└────────────────────────────┬─────────────────────────────────┘
                             │
┌────────────────────────────▼─────────────────────────────────┐
│                        DATA LAYER                            │
│  NASA POWER API → Raw CSV → Preprocessed → lstm_best.pth     │
│                                          → rl_agent.zip      │
└──────────────────────────────────────────────────────────────┘
```

---

## Tech Stack

### Frontend
- **React 19.2** + **Vite 7.3** — SPA with fast hot module replacement
- **Tailwind CSS 4.2** — utility-first styling
- **Zustand 4.5** — lightweight global state management
- **Recharts 3.7** — real-time multi-series data visualization
- **React Router 6.22** — client-side routing with protected routes
- **Axios 1.13** — REST API HTTP client
- **React Hot Toast** — non-intrusive toast notifications

### Backend
- **FastAPI 0.109** — async REST API and WebSocket server
- **PyTorch 2.2.2** — LSTM training and inference
- **Stable-Baselines3 2.2.1** — PPO reinforcement learning agent
- **Gymnasium 0.29** — custom RL environment for grid control
- **Pandas 2.1** + **NumPy 1.26** — data processing and feature engineering
- **Scikit-learn 1.4** — normalization and preprocessing utilities

### ML Pipeline
- **Data**: 2 years of real hourly weather data from NASA POWER API — Ramanathapuram, Tamil Nadu (9.3°N, 78.8°E)
- **LSTM**: Multi-task predictor with 4 output heads, trained on 2023–2025 solar irradiance history
- **RL Agent**: PPO with 15-dim observation space and 7-dim continuous action space

---

## ML Models

### LSTM Curtailment Predictor

```
Input:  24-hour rolling window × 7 features
        [irradiance, cloud_cover, temperature, humidity,
         wind_speed, solar_output, grid_load]

Architecture:
  LSTM Layer 1  →  128 units
  LSTM Layer 2  →  64 units
  Output Head 1 →  curtailment_risk %    (sigmoid)
  Output Head 2 →  excess_mw             (relu)
  Output Head 3 →  deficit_risk %        (sigmoid)
  Output Head 4 →  solar_drop_prob       (sigmoid)

Horizon: 30 minutes ahead
Data:    NASA POWER, 2023–2025, hourly, Ramanathapuram TN
```

### PPO Reinforcement Learning Agent

```
Observation (15-dim):
  [solar_output, battery_soc, grid_load, grid_frequency,
   curtailment_risk, excess_mw, irradiance, cloud_cover,
   temperature, humidity, wind_speed,
   factory_1_load, factory_2_load, factory_3_load,
   time_of_day_sin]

Action (7-dim continuous):
  [battery_charge_rate, battery_discharge_rate,
   panel_tilt_angle, inverter_throttle,
   factory_1_offer_mw, factory_2_offer_mw, factory_3_offer_mw]

Reward: Minimize curtailed MW + Maintain 50 Hz frequency
        + Maximize battery round-trip efficiency
```

---

## Project Structure

```
solarsync/
├── frontend/
│   └── src/
│       ├── pages/
│       │   ├── Overview.jsx      # Main real-time dashboard
│       │   ├── SolarPlant.jsx    # Panel angle + inverter controls
│       │   ├── Factories.jsx     # Factory flexible load management
│       │   ├── Storage.jsx       # Battery SoC + charge curves
│       │   ├── Marketplace.jsx   # P2P energy offer board
│       │   ├── Alerts.jsx        # Curtailment and grid alerts
│       │   ├── AuditLog.jsx      # Exportable action history
│       │   └── Settings.jsx      # User preferences + data export
│       ├── components/
│       │   ├── layout/           # AppLayout, Sidebar, Topbar
│       │   ├── cards/            # KPICard
│       │   ├── modals/           # TiltPanel, Battery, Notify, Offer
│       │   ├── TimelineChart.jsx # Multi-series real-time chart
│       │   └── FactoryPanel.jsx  # Factory status overview
│       ├── context/              # SimulationContext (WebSocket)
│       ├── store/                # Zustand stores
│       └── utils/                # Helpers
│
├── backend/
│   └── app/
│       ├── api/main.py           # FastAPI + WebSocket + sim loop
│       ├── simulators/
│       │   ├── solar_farm.py     # 850 MW PV plant simulator
│       │   ├── factory.py        # Textile, Dairy, ColdStorage
│       │   ├── battery.py        # SoC physics model
│       │   ├── grid.py           # TANGEDCO 15,000 MW grid
│       │   └── weather.py        # Irradiance + weather
│       └── models/
│           ├── lstm_predictor.py # Multi-task LSTM
│           └── rl_controller.py  # PPO agent + Gym env
│
├── scripts/
│   ├── 1_download_nasa_real_data.py
│   ├── 2_preprocess_data.py
│   ├── 3_train_lstm.py
│   └── 4_train_rl.py
│
└── data/
    ├── raw/        # NASA POWER raw CSV
    ├── processed/  # train.csv, val.csv, scaler_params.json
    └── models/     # lstm_best.pth, rl_agent_trained.zip
```

---

## Getting Started

### Prerequisites
- Python 3.11+
- Node.js 18+

### 1. Clone

```bash
git clone https://github.com/hemeshakthi/solarsync.git
cd solarsync
```

### 2. Backend

```bash
cd backend
python -m venv venv
venv\Scripts\activate       # Windows
# source venv/bin/activate  # macOS/Linux

pip install -r requirements.txt
cp .env.example .env
```

### 3. Start backend server

```bash
uvicorn app.api.main:app --reload --host 0.0.0.0 --port 8000
```

Swagger docs: `http://localhost:8000/docs`

### 4. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`

### 5. Login credentials

| Role | Username | Access |
|---|---|---|
| Solar Operator | `solar_op` | Full plant + battery + marketplace control |
| Factory Manager | `factory_mgr` | Factory flexible load management |
| Grid Manager | `grid_mgr` | Grid monitoring + curtailment orders |

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Health check |
| `POST` | `/api/start` | Start simulation |
| `POST` | `/api/pause` | Pause simulation |
| `POST` | `/api/reset` | Reset to 6 AM state |
| `GET` | `/api/state` | Full system state snapshot |
| `GET` | `/api/predictions` | LSTM curtailment predictions |
| `GET` | `/api/notifications` | Recent event notifications |
| `GET` | `/api/history` | Chart-ready historical data (500 pts) |
| `POST` | `/api/control` | Manual override (angle, inverter, battery, offers) |
| `WS` | `/ws` | Real-time state stream at 1 Hz |

---

## Simulation Parameters

| Parameter | Value |
|---|---|
| Solar Farm Capacity | 850 MW |
| On-site Battery | 50 MWh |
| Grid Capacity | 15,000 MW (TANGEDCO) |
| Simulation Speed | 60× real-time |
| Prediction Horizon | 30 minutes |
| WebSocket Rate | 1 Hz |
| Training Data | 2 years hourly (NASA POWER 2023–2025) |
| Location | Ramanathapuram, TN — 9.3°N, 78.8°E |

---

## Roadmap

- [ ] PostgreSQL for persistent simulation history
- [ ] Docker Compose deployment
- [ ] Live TANGEDCO API integration
- [ ] Multi-region support (beyond Tamil Nadu)
- [ ] Mobile-responsive layout
- [ ] Email/SMS alerts via Twilio
- [ ] Multi-agent RL across factories

---

## License

MIT License — see [LICENSE](LICENSE) for details.

---

## Acknowledgements

- [NASA POWER API](https://power.larc.nasa.gov/) — Real solar and meteorological data
- [TANGEDCO](https://www.tangedco.gov.in/) — Tamil Nadu power grid reference
- [Stable-Baselines3](https://stable-baselines3.readthedocs.io/) — PPO implementation
- [FastAPI](https://fastapi.tiangolo.com/) — Backend framework

---

<p align="center">Built to prevent renewable energy waste in Tamil Nadu, India</p>
