import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import {
  Wifi, WifiOff, Play, Pause, RotateCcw, Gauge,
  Sun, Activity, Zap,
} from 'lucide-react';

import SolarFarmPanel   from './components/SolarFarmPanel';
import FactoryPanel     from './components/FactoryPanel';
import PredictionPanel  from './components/PredictionPanel';
import NotificationFeed from './components/NotificationFeed';
import TimelineChart    from './components/TimelineChart';

const API         = 'http://localhost:8000';
const WS_URL      = 'ws://localhost:8000/ws';
const MAX_HISTORY = 200;

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatSimTime(h) {
  if (h == null) return '--:--';
  const hour = Math.floor(h % 24);
  const min  = Math.round((h % 1) * 60);
  return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// ── Small reusable components ─────────────────────────────────────────────────

function StatusBadge({ connected }) {
  return (
    <div className={`flex items-center gap-1.5 text-xs px-2 py-1 rounded-full font-medium transition-all ${
      connected
        ? 'bg-green-900/50 text-green-400 border border-green-700/50'
        : 'bg-red-900/50 text-red-400 border border-red-700/50 animate-pulse'
    }`}>
      {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
      {connected ? 'LIVE' : 'CONNECTING…'}
    </div>
  );
}

function TopStat({ icon, label, value, unit, color = 'text-white' }) {
  return (
    <div className="bg-gray-800/60 border border-gray-700/40 rounded-lg px-3 py-1.5 flex items-center gap-2">
      <div className="text-gray-500">{icon}</div>
      <div>
        <div className="text-gray-500 text-xs">{label}</div>
        <div className={`font-mono font-bold text-sm ${color}`}>
          {value} <span className="text-gray-600 font-normal text-xs">{unit}</span>
        </div>
      </div>
    </div>
  );
}

function Placeholder({ label }) {
  return (
    <div className="bg-gray-800/40 border border-gray-700/30 rounded-xl p-4 flex flex-col items-center justify-center gap-2 min-h-28">
      <p className="text-gray-600 text-sm">{label}</p>
      <p className="text-gray-700 text-xs">Waiting for data…</p>
    </div>
  );
}

function Row({ label, value, color = 'text-white' }) {
  return (
    <div className="flex justify-between text-xs border-b border-gray-700/30 pb-1 last:border-0 last:pb-0">
      <span className="text-gray-500">{label}</span>
      <span className={`font-mono font-semibold ${color}`}>{value}</span>
    </div>
  );
}

// ── Grid + Weather panel (right column) ───────────────────────────────────────

function GridWeatherPanel({ grid, weather }) {
  if (!grid && !weather) return <Placeholder label="Grid & Weather" />;

  const {
    current_load_mw          = 0,
    capacity_mw               = 15000,
    frequency_hz              = 50,
    congestion_level_pct      = 0,
    available_capacity_mw     = 0,
    active_curtailment_orders = 0,
    active_curtailment_mw     = 0,
    total_curtailment_events  = 0,
  } = grid ?? {};

  const {
    irradiance_wm2  = 0,
    cloud_cover_pct = 0,
    temperature_c   = 0,
    wind_speed_kmh  = 0,
    humidity_percent= 0,
    sun_angle_deg   = 0,
  } = weather ?? {};

  const freqOk        = Math.abs(frequency_hz - 50) <= 0.05;
  const congestionHigh= congestion_level_pct > 90;

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Grid */}
      <div className="bg-gradient-to-b from-gray-800/60 to-gray-900/60 border border-gray-700/40 rounded-xl p-4">
        <h2 className="text-white font-bold text-sm mb-3 flex items-center gap-2">
          <Activity size={15} className="text-blue-400" /> TANGEDCO Grid
        </h2>
        <div className="space-y-2">
          <Row
            label="Load"
            value={`${current_load_mw.toFixed(0)} / ${capacity_mw.toLocaleString()} MW`}
            color={congestionHigh ? 'text-red-300' : 'text-white'}
          />
          <div className="w-full bg-gray-700 rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all duration-700 ${congestionHigh ? 'bg-red-500' : 'bg-blue-400'}`}
              style={{ width: `${Math.min(100, congestion_level_pct)}%` }}
            />
          </div>
          <Row
            label="Congestion"
            value={`${congestion_level_pct.toFixed(1)}%`}
            color={congestionHigh ? 'text-red-300' : 'text-green-300'}
          />
          <Row label="Available"   value={`${available_capacity_mw.toFixed(0)} MW`}  color="text-green-300" />
          <Row
            label="Frequency"
            value={`${frequency_hz.toFixed(4)} Hz`}
            color={freqOk ? 'text-green-300' : 'text-red-300'}
          />
          <Row
            label="Active curtailments"
            value={String(active_curtailment_orders)}
            color={active_curtailment_orders > 0 ? 'text-orange-300' : 'text-gray-400'}
          />
          {active_curtailment_mw > 0 && (
            <Row label="Curtailing now" value={`${active_curtailment_mw.toFixed(0)} MW`} color="text-orange-300" />
          )}
          <Row label="Total events" value={String(total_curtailment_events)} color="text-gray-400" />
        </div>
      </div>

      {/* Weather */}
      <div className="bg-gradient-to-b from-sky-900/30 to-sky-950/50 border border-sky-700/30 rounded-xl p-4">
        <h2 className="text-white font-bold text-sm mb-3 flex items-center gap-2">
          <span>☁️</span> Weather
        </h2>
        <div className="space-y-2">
          <Row label="Irradiance"  value={`${irradiance_wm2.toFixed(0)} W/m²`}   color="text-yellow-300" />
          <Row label="Sun angle"   value={`${sun_angle_deg.toFixed(1)}°`}          color="text-yellow-300" />
          <Row
            label="Cloud cover"
            value={`${cloud_cover_pct.toFixed(0)}%`}
            color={cloud_cover_pct > 60 ? 'text-orange-300' : 'text-white'}
          />
          <Row label="Temperature" value={`${temperature_c.toFixed(1)} °C`}       color="text-white" />
          <Row label="Wind"        value={`${wind_speed_kmh.toFixed(0)} km/h`}    color="text-white" />
          <Row label="Humidity"    value={`${humidity_percent.toFixed(0)}%`}       color="text-white" />
        </div>
      </div>
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [state,         setState]         = useState(null);
  const [history,       setHistory]       = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [wsConnected,   setWsConnected]   = useState(false);
  const [simRunning,    setSimRunning]    = useState(false);
  const [error,         setError]         = useState(null);

  const wsRef       = useRef(null);
  const reconnTimer = useRef(null);

  // ── WebSocket ─────────────────────────────────────────────────────────────

  const connectWs = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    try {
      const ws = new WebSocket(WS_URL);

      ws.onopen = () => {
        setWsConnected(true);
        setError(null);
        clearTimeout(reconnTimer.current);
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          setState(data);
          setSimRunning(data.running ?? false);
          setHistory((prev) => {
            const next = [...prev, data];
            return next.length > MAX_HISTORY ? next.slice(-MAX_HISTORY) : next;
          });
        } catch { /* ignore malformed frame */ }
      };

      ws.onclose = () => {
        setWsConnected(false);
        reconnTimer.current = setTimeout(connectWs, 3000);
      };

      ws.onerror = () => {
        setError('Cannot reach backend. Run: uvicorn backend.app.api.main:app --reload --port 8000');
        ws.close();
      };

      wsRef.current = ws;
    } catch {
      setError('WebSocket connection failed.');
      reconnTimer.current = setTimeout(connectWs, 3000);
    }
  }, []);

  useEffect(() => {
    connectWs();
    return () => {
      clearTimeout(reconnTimer.current);
      wsRef.current?.close();
    };
  }, [connectWs]);

  // ── Poll notifications ────────────────────────────────────────────────────

  useEffect(() => {
    const poll = async () => {
      try {
        const { data } = await axios.get(`${API}/api/notifications`);
        setNotifications(data.notifications ?? []);
      } catch { /* backend offline */ }
    };
    poll();
    const id = setInterval(poll, 5000);
    return () => clearInterval(id);
  }, []);

  // ── API controls ──────────────────────────────────────────────────────────

  const apiPost = async (path) => {
    try { await axios.post(`${API}${path}`); }
    catch { setError(`API call failed: POST ${path}`); }
  };

  const handleStart = ()  => { apiPost('/api/start'); setSimRunning(true); };
  const handlePause = ()  => { apiPost('/api/pause'); setSimRunning(false); };
  const handleReset = ()  => {
    apiPost('/api/reset');
    setHistory([]);
    setNotifications([]);
    setSimRunning(false);
  };

  // ── Derived values ────────────────────────────────────────────────────────

  const sf        = state?.solar_farm;
  const factories = state?.factories ?? [];
  const grid      = state?.grid;
  const weather   = state?.weather;
  const preds     = state?.predictions;
  const simHour   = state?.simulation_hour ?? 6;

  const totalFactoryLoad = factories.reduce((s, f) => s + (f.current_load_mw ?? 0), 0);
  const gridFreq         = grid?.frequency_hz ?? 50;
  const freqColor        = Math.abs(gridFreq - 50) > 0.10 ? 'text-red-400' : 'text-green-400';
  const congPct          = grid?.congestion_level_pct ?? 0;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-950 text-white" style={{ minWidth: 1400 }}>

      {/* ── TOP BAR ─────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 bg-gray-900/95 backdrop-blur border-b border-gray-700/50 px-4 py-2">
        <div className="flex items-center justify-between gap-3">

          {/* Title */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="p-1.5 bg-yellow-400/10 rounded-lg">
              <Sun size={18} className="text-yellow-400" />
            </div>
            <div>
              <h1 className="text-white font-bold text-sm leading-tight">SolarSync Live Dashboard</h1>
              <p className="text-gray-500 text-xs">Tamil Nadu Solar Curtailment Management</p>
            </div>
          </div>

          {/* Live stats */}
          <div className="flex items-center gap-2">
            <TopStat icon={<Gauge size={13} />}    label="Sim Time"  value={formatSimTime(simHour)} unit="" color="text-yellow-300" />
            <TopStat icon={<Activity size={13} />} label="Frequency" value={gridFreq.toFixed(3)}    unit="Hz" color={freqColor} />
            <TopStat icon={<Zap size={13} />}      label="Solar"     value={(sf?.current_output_mw ?? 0).toFixed(0)} unit="MW" color="text-yellow-300" />
            <TopStat icon={<Activity size={13} />} label="Congestion" value={`${congPct.toFixed(1)}%`} unit="" color={congPct > 90 ? 'text-red-400' : 'text-green-400'} />
            <TopStat icon={<Zap size={13} />}      label="Factories" value={totalFactoryLoad.toFixed(0)} unit="MW" color="text-blue-300" />
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <StatusBadge connected={wsConnected} />

            <button
              onClick={simRunning ? handlePause : handleStart}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                simRunning
                  ? 'bg-orange-500/20 text-orange-300 border-orange-600/50 hover:bg-orange-500/30'
                  : 'bg-green-500/20 text-green-300 border-green-600/50 hover:bg-green-500/30'
              }`}
            >
              {simRunning ? <><Pause size={12} /> Pause</> : <><Play size={12} /> Start</>}
            </button>

            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-700/50 text-gray-300 border border-gray-600/40 hover:bg-gray-600/50 transition-all"
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>
        </div>

        {/* Error banner */}
        {error && (
          <div className="mt-2 text-xs text-red-300 bg-red-900/30 border border-red-700/40 rounded px-3 py-1.5 flex justify-between items-center">
            <span>⚠ {error}</span>
            <button onClick={() => setError(null)} className="text-red-400 hover:text-red-200 ml-4">✕</button>
          </div>
        )}
      </header>

      {/* ── MAIN 4-COLUMN GRID ──────────────────────────────────────────── */}
      <main className="p-3 grid grid-cols-12 gap-3">

        {/* Column 1 — Solar Farm */}
        <section className="col-span-3">
          {sf
            ? <SolarFarmPanel solarFarm={sf} />
            : <Placeholder label="Solar Farm — waiting for data" />
          }
        </section>

        {/* Column 2-3 — Factories */}
        <section className="col-span-3 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-gray-400 text-xs font-semibold uppercase tracking-wider">Factories</h2>
            <span className="text-gray-500 text-xs font-mono">{totalFactoryLoad.toFixed(0)} MW total</span>
          </div>
          {factories.length > 0
            ? factories.map((f, i) => <FactoryPanel key={i} factory={f} index={i} />)
            : [0, 1, 2].map((i) => <Placeholder key={i} label={`Factory ${i + 1}`} />)
          }
        </section>

        {/* Column 3 — Predictions + Notifications */}
        <section className="col-span-3 flex flex-col gap-3">
          {preds
            ? <PredictionPanel predictions={preds} />
            : <Placeholder label="LSTM Predictions" />
          }
          <div className="flex-1" style={{ minHeight: 200 }}>
            <NotificationFeed notifications={notifications} />
          </div>
        </section>

        {/* Column 4 — Grid + Weather */}
        <section className="col-span-3">
          <GridWeatherPanel grid={grid} weather={weather} />
        </section>

      </main>

      {/* ── BOTTOM — Timeline Chart ──────────────────────────────────────── */}
      <section className="px-3 pb-4">
        <TimelineChart history={history} />
      </section>

    </div>
  );
}
