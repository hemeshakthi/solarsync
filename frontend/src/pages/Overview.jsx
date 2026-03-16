import { useState, useEffect, useRef } from 'react';
import { Play, Pause, RotateCcw, Activity, Cloud, AlertTriangle, CheckCircle, X } from 'lucide-react';
import SolarFarmPanel   from '../components/SolarFarmPanel';
import FactoryPanel     from '../components/FactoryPanel';
import PredictionPanel  from '../components/PredictionPanel';
import NotificationFeed from '../components/NotificationFeed';
import TimelineChart    from '../components/TimelineChart';
import ActionCenter     from '../components/ActionCenter';
import TiltPanelModal      from '../components/modals/TiltPanelModal';
import BatteryControlModal from '../components/modals/BatteryControlModal';
import NotifyFactoriesModal from '../components/modals/NotifyFactoriesModal';
import PublishOfferModal    from '../components/modals/PublishOfferModal';
import { useSimulation }   from '../context/SimulationContext';
import { useSimulationStore } from '../store/simulationStore';
import { useAuditStore }   from '../store/auditStore';
import toast from 'react-hot-toast';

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

function GridWeatherPanel({ grid, weather }) {
  if (!grid && !weather) return <Placeholder label="Grid & Weather" />;
  const {
    current_load_mw = 0, capacity_mw = 15000, frequency_hz = 50,
    congestion_level_pct = 0, available_capacity_mw = 0,
    active_curtailment_orders = 0, active_curtailment_mw = 0, total_curtailment_events = 0,
  } = grid ?? {};
  const {
    irradiance_wm2 = 0, cloud_cover_pct = 0, temperature_c = 0,
    wind_speed_kmh = 0, humidity_percent = 0, sun_angle_deg = 0,
  } = weather ?? {};
  const freqOk         = Math.abs(frequency_hz - 50) <= 0.05;
  const congestionHigh = congestion_level_pct > 90;

  return (
    <div className="flex flex-col gap-3 h-full">
      <div className="bg-gradient-to-b from-gray-800/60 to-gray-900/60 border border-gray-700/40 rounded-xl p-4">
        <h2 className="text-white font-bold text-sm mb-3 flex items-center gap-2">
          <Activity size={15} className="text-blue-400" /> TANGEDCO Grid
        </h2>
        <div className="space-y-2">
          <Row label="Load" value={`${current_load_mw.toFixed(0)} / ${capacity_mw.toLocaleString()} MW`} color={congestionHigh ? 'text-red-300' : 'text-white'} />
          <div className="w-full bg-gray-700 rounded-full h-2">
            <div className={`h-2 rounded-full transition-all duration-700 ${congestionHigh ? 'bg-red-500' : 'bg-blue-400'}`}
                 style={{ width: `${Math.min(100, congestion_level_pct)}%` }} />
          </div>
          <Row label="Congestion"          value={`${congestion_level_pct.toFixed(1)}%`}     color={congestionHigh ? 'text-red-300' : 'text-green-300'} />
          <Row label="Available"           value={`${available_capacity_mw.toFixed(0)} MW`}   color="text-green-300" />
          <Row label="Frequency"           value={`${frequency_hz.toFixed(4)} Hz`}             color={freqOk ? 'text-green-300' : 'text-red-300'} />
          <Row label="Active curtailments" value={String(active_curtailment_orders)}           color={active_curtailment_orders > 0 ? 'text-orange-300' : 'text-gray-400'} />
          {active_curtailment_mw > 0 && (
            <Row label="Curtailing now" value={`${active_curtailment_mw.toFixed(0)} MW`} color="text-orange-300" />
          )}
          <Row label="Total events" value={String(total_curtailment_events)} color="text-gray-400" />
        </div>
      </div>

      <div className="bg-gradient-to-b from-sky-900/30 to-sky-950/50 border border-sky-700/30 rounded-xl p-4">
        <h2 className="text-white font-bold text-sm mb-3 flex items-center gap-2">
          <Cloud size={15} className="text-sky-400" /> Weather
        </h2>
        <div className="space-y-2">
          <Row label="Irradiance"  value={`${irradiance_wm2.toFixed(0)} W/m²`}   color="text-yellow-300" />
          <Row label="Sun angle"   value={`${sun_angle_deg.toFixed(1)}°`}          color="text-yellow-300" />
          <Row label="Cloud cover" value={`${cloud_cover_pct.toFixed(0)}%`}       color={cloud_cover_pct > 60 ? 'text-orange-300' : 'text-white'} />
          <Row label="Temperature" value={`${temperature_c.toFixed(1)} °C`}       color="text-white" />
          <Row label="Wind"        value={`${wind_speed_kmh.toFixed(0)} km/h`}    color="text-white" />
          <Row label="Humidity"    value={`${humidity_percent.toFixed(0)}%`}       color="text-white" />
        </div>
      </div>
    </div>
  );
}

// ── Deficit Action Modal ──────────────────────────────────────────────────────

function DeficitModal({ config, onClose }) {
  const [progress, setProgress] = useState(0);
  const [stepIdx,  setStepIdx]  = useState(0);
  const [done,     setDone]     = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!config) return;
    setProgress(0); setStepIdx(0); setDone(false);
    const total = 2200, tick = 40, ticks = total / tick;
    let elapsed = 0;
    timerRef.current = setInterval(() => {
      elapsed += 1;
      const pct = Math.min(100, (elapsed / ticks) * 100);
      setProgress(pct);
      setStepIdx(Math.min(config.steps.length - 1, Math.floor((elapsed / ticks) * config.steps.length)));
      if (elapsed >= ticks) {
        clearInterval(timerRef.current);
        setProgress(100); setDone(true);
        config.onDone?.();
      }
    }, tick);
    return () => clearInterval(timerRef.current);
  }, [config]);

  if (!config) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-gray-900 border border-gray-700/60 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-white font-bold text-sm">{config.title}</h3>
          {done && <button onClick={onClose} className="text-gray-500 hover:text-gray-300"><X size={16} /></button>}
        </div>
        <div className="mb-4">
          <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
            <div className="h-2 rounded-full bg-orange-400 transition-none" style={{ width: `${progress.toFixed(0)}%`, transition: 'width 40ms linear' }} />
          </div>
          <div className="flex justify-between text-xs text-gray-500 mt-1">
            <span>{done ? '✓ Complete' : config.steps[stepIdx]}</span>
            <span>{progress.toFixed(0)}%</span>
          </div>
        </div>
        <div className="space-y-1.5 mb-4">
          {config.steps.map((s, i) => (
            <div key={i} className={`flex items-center gap-2 text-xs ${
              i < stepIdx || done ? 'text-green-400' : i === stepIdx ? 'text-white' : 'text-gray-600'
            }`}>
              <span className="w-3 h-3 flex items-center justify-center shrink-0">
                {i < stepIdx || done
                  ? <CheckCircle size={11} className="text-green-400" />
                  : <span className={`w-1.5 h-1.5 rounded-full ${i === stepIdx ? 'bg-orange-400 animate-pulse' : 'bg-gray-700'}`} />
                }
              </span>
              {s}
            </div>
          ))}
        </div>
        {done && (
          <button onClick={onClose} className="w-full py-2 text-xs font-medium bg-green-500/20 text-green-300 border border-green-500/30 rounded-lg hover:bg-green-500/30 transition-all">
            Done
          </button>
        )}
      </div>
    </div>
  );
}

// ── Deficit Playbook Banner ───────────────────────────────────────────────────

function DeficitPlaybook({ cloudCover, solarOutput, addLog }) {
  const [dismissed,   setDismissed]   = useState(false);
  const [deficitModal, setDeficitModal] = useState(null);

  const isDeficit = cloudCover > 60 || solarOutput < 80;
  if (!isDeficit || dismissed) return null;

  const predictedDrop  = Math.max(0, 200 - solarOutput).toFixed(0);
  const minutesAway    = Math.max(5, Math.round(20 - cloudCover / 10));

  const actions = [
    {
      label: 'Discharge Battery 25 MW',
      title: 'Discharging Battery Reserve',
      steps: ['Checking battery SoC…', 'Configuring inverter output…', 'Ramping discharge to 25 MW…', '✓ Battery supporting grid at 25 MW'],
      onDone: () => { addLog('Deficit Action: Battery Discharge', { rate: '25 MW', trigger: 'Deficit Playbook' }); toast.success('Battery discharging at 25 MW'); },
    },
    {
      label: 'Reduce Non-Critical Loads',
      title: 'Reducing Non-Critical Loads',
      steps: ['Identifying flexible loads…', 'Sending curtail signals to factories…', 'Verifying load reduction…', '✓ Loads reduced by 45 MW'],
      onDone: () => { addLog('Deficit Action: Load Reduction', { reduced: '45 MW', trigger: 'Deficit Playbook' }); toast.success('Non-critical loads reduced by 45 MW'); },
    },
    {
      label: 'Import from Grid',
      title: 'Initiating Grid Import',
      steps: ['Contacting TANGEDCO dispatch…', 'Configuring import relay…', 'Ramping import at 50 MW…', '✓ Importing 50 MW from TANGEDCO grid'],
      onDone: () => { addLog('Deficit Action: Grid Import', { rate: '50 MW', trigger: 'Deficit Playbook' }); toast.success('Importing 50 MW from grid'); },
    },
    {
      label: 'Frequency Support Mode',
      title: 'Activating Frequency Support',
      steps: ['Engaging primary frequency response…', 'Configuring droop settings…', 'Broadcasting to all inverters…', '✓ Frequency support mode active'],
      onDone: () => { addLog('Deficit Action: Frequency Support', { mode: 'Primary Response', trigger: 'Deficit Playbook' }); toast.success('Frequency support mode activated'); },
    },
  ];

  return (
    <>
      <div className="mx-3 mb-3 bg-orange-950/40 border border-orange-600/50 rounded-2xl p-4">
        <div className="flex items-start justify-between mb-3">
          <div>
            <h3 className="text-orange-300 font-bold text-sm flex items-center gap-2">
              <Cloud size={15} /> Solar Deficit Playbook
            </h3>
            <p className="text-gray-400 text-xs mt-1">
              Cloud-induced drop predicted: <span className="text-orange-300 font-semibold">{predictedDrop} MW</span> in ~{minutesAway} minutes
              (cloud cover {cloudCover.toFixed(0)}%)
            </p>
          </div>
          <button onClick={() => setDismissed(true)} className="text-gray-600 hover:text-gray-400 transition-colors ml-2">
            <X size={14} />
          </button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {actions.map((a) => (
            <button
              key={a.label}
              onClick={() => setDeficitModal(a)}
              className="flex flex-col items-center gap-1.5 p-2.5 bg-orange-900/30 hover:bg-orange-800/40 border border-orange-700/30 rounded-xl text-center transition-all"
            >
              <span className="text-orange-200 text-xs font-medium leading-tight">{a.label}</span>
            </button>
          ))}
        </div>
      </div>
      <DeficitModal config={deficitModal} onClose={() => setDeficitModal(null)} />
    </>
  );
}

// ── Explainability Panel ──────────────────────────────────────────────────────

function ExplainabilityPanel({ curtailmentProb, congestionPct, soc, solarOutput }) {
  const [dismissed, setDismissed] = useState(false);
  if (curtailmentProb < 0.5 || dismissed) return null;

  const reasons = [];
  if (congestionPct > 80)   reasons.push({ title: `High grid congestion (${congestionPct.toFixed(0)}%)`,   detail: 'Grid is near maximum transmission capacity — solar cannot be exported.' });
  if (soc > 80)             reasons.push({ title: `Battery near full (${soc.toFixed(0)}% SoC)`,            detail: 'Limited absorption capacity — battery cannot accept more solar energy.' });
  if (solarOutput > 700)    reasons.push({ title: `Peak solar generation (${solarOutput.toFixed(0)} MW)`,  detail: 'Midday irradiance spike exceeding grid absorption limits.' });
  if (congestionPct > 60)   reasons.push({ title: 'Insufficient flex response from factories',             detail: 'Factories have not yet absorbed available solar offer.' });
  if (reasons.length === 0) reasons.push({ title: 'Multiple overlapping risk factors',                     detail: 'Combination of generation, storage, and grid conditions.' });

  const top3 = reasons.slice(0, 3);

  return (
    <div className="mx-3 mb-3 bg-purple-950/30 border border-purple-700/40 rounded-2xl p-4">
      <div className="flex items-start justify-between mb-3">
        <h3 className="text-purple-300 font-bold text-sm flex items-center gap-2">
          Why is curtailment risk high?
        </h3>
        <button onClick={() => setDismissed(true)} className="text-gray-600 hover:text-gray-400 transition-colors">
          <X size={14} />
        </button>
      </div>
      <div className="space-y-2">
        {top3.map((r, i) => (
          <div key={i} className="flex items-start gap-2.5">
            <span className="text-purple-400 font-bold text-xs shrink-0 mt-0.5">{i + 1}.</span>
            <div>
              <div className="text-purple-200 text-xs font-semibold">{r.title}</div>
              <div className="text-gray-500 text-xs mt-0.5">{r.detail}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Overview() {
  const {
    solarFarm, factories, grid, weather, predictions,
    notifications, history,
    simRunning, error, setError,
    handleStart, handlePause, handleReset,
  } = useSimulation();

  const { panelTiltOverride, batteryMode, setPanelTilt, setBatteryMode, notifyFactory, publishOffer } = useSimulationStore();
  const addLog = useAuditStore((s) => s.addLog);

  const [tiltOpen,    setTiltOpen]    = useState(false);
  const [batteryOpen, setBatteryOpen] = useState(false);
  const [notifyOpen,  setNotifyOpen]  = useState(false);
  const [offerOpen,   setOfferOpen]   = useState(false);

  const totalFactoryLoad = factories.reduce((s, f) => s + (f.current_load_mw ?? 0), 0);
  const sf = solarFarm ?? {};

  const handleTiltSave = (angle) => {
    setPanelTilt(angle);
    addLog('Panel Tilt Override', { angle: `${angle}°`, source: 'Action Center' });
    toast.success(`✓ Panels tilted to ${angle}°`);
    setTiltOpen(false);
  };

  const handleBatterySave = (mode) => {
    setBatteryMode(mode);
    addLog('Battery Mode Change', { mode, source: 'Action Center' });
    toast.success(`✓ Battery mode: ${mode}`);
    setBatteryOpen(false);
  };

  const handleNotifySend = (factoryName, message) => {
    notifyFactory(factoryName);
    addLog('Factory Notification Sent', { factory: factoryName, message: message.slice(0, 60) });
    toast.success(`✓ Notified ${factoryName}`);
    setNotifyOpen(false);
  };

  const handleOfferPublish = (offer) => {
    publishOffer(offer);
    addLog('Marketplace Offer Published', { type: offer.type, quantity: `${offer.quantity_mw} MW` });
    toast.success('✓ Offer published to marketplace');
    setOfferOpen(false);
  };

  return (
    <div className="min-h-full" style={{ minWidth: 1100 }}>

      {/* Sub-header: simulation controls */}
      <div className="sticky top-0 z-30 bg-gray-900/90 backdrop-blur border-b border-gray-700/40 px-4 py-2 flex items-center justify-between gap-3">
        <span className="text-gray-400 text-xs font-semibold uppercase tracking-wider">Live Dashboard</span>
        <div className="flex items-center gap-2">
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
        <div className="mx-3 mt-2 text-xs text-red-300 bg-red-900/30 border border-red-700/40 rounded px-3 py-1.5 flex justify-between items-center">
          <span>⚠ {error}</span>
          <button onClick={() => setError(null)} className="text-red-400 hover:text-red-200 ml-4">✕</button>
        </div>
      )}

      {/* ⚠️ Deficit Playbook — appears when cloud cover > 60% or solar output < 80 MW */}
      <DeficitPlaybook
        cloudCover={weather?.cloud_cover_pct ?? 0}
        solarOutput={sf.current_output_mw ?? 0}
        addLog={addLog}
      />

      {/* 🧠 Explainability Panel — appears when curtailment probability > 50% */}
      <ExplainabilityPanel
        curtailmentProb={predictions?.curtailment_prob ?? 0}
        congestionPct={grid?.congestion_level_pct ?? 0}
        soc={sf.soc_percent ?? 0}
        solarOutput={sf.current_output_mw ?? 0}
      />

      {/* ⚡ AI Action Center — appears when curtailment > 50% or congestion > 80% */}
      <div className="pt-1">
        <ActionCenter
          curtailmentProb={predictions?.curtailment_prob ?? 0}
          congestionPct={grid?.congestion_level_pct ?? 0}
          panelAngle={sf.panel_angle ?? 0}
          optimalAngle={sf.optimal_angle ?? 0}
          factories={factories}
          onTiltPanels={() => setTiltOpen(true)}
          onChargeBattery={() => setBatteryOpen(true)}
          onNotifyFactories={() => setNotifyOpen(true)}
          onPublishOffer={() => setOfferOpen(true)}
        />
      </div>

      {/* 4-column grid */}
      <div className="p-3 grid grid-cols-12 gap-3">
        <section className="col-span-3">
          {solarFarm
            ? <SolarFarmPanel solarFarm={solarFarm} />
            : <Placeholder label="Solar Farm — waiting for data" />}
        </section>

        <section className="col-span-3 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-gray-400 text-xs font-semibold uppercase tracking-wider">Factories</h2>
            <span className="text-gray-500 text-xs font-mono">{totalFactoryLoad.toFixed(0)} MW total</span>
          </div>
          {factories.length > 0
            ? factories.map((f, i) => <FactoryPanel key={i} factory={f} index={i} />)
            : [0, 1, 2].map((i) => <Placeholder key={i} label={`Factory ${i + 1}`} />)}
        </section>

        <section className="col-span-3 flex flex-col gap-3">
          {predictions
            ? <PredictionPanel predictions={predictions} />
            : <Placeholder label="LSTM Predictions" />}
          <div className="flex-1" style={{ minHeight: 200 }}>
            <NotificationFeed notifications={notifications} />
          </div>
        </section>

        <section className="col-span-3">
          <GridWeatherPanel grid={grid} weather={weather} />
        </section>
      </div>

      {/* Timeline Chart */}
      <section className="px-3 pb-4">
        <TimelineChart history={history} />
      </section>

      {/* Modals */}
      <TiltPanelModal
        open={tiltOpen}
        onClose={() => setTiltOpen(false)}
        currentAngle={panelTiltOverride ?? sf.panel_angle ?? 0}
        optimalAngle={sf.optimal_angle ?? 0}
        onSave={handleTiltSave}
      />
      <BatteryControlModal
        open={batteryOpen}
        onClose={() => setBatteryOpen(false)}
        currentMode={batteryMode}
        soc={sf.soc_percent ?? 50}
        onSave={handleBatterySave}
      />
      <NotifyFactoriesModal
        open={notifyOpen}
        factory={null}
        onClose={() => setNotifyOpen(false)}
        onSend={handleNotifySend}
      />
      <PublishOfferModal
        open={offerOpen}
        onClose={() => setOfferOpen(false)}
        onPublish={handleOfferPublish}
        currentOutput={sf.current_output_mw ?? 0}
      />
    </div>
  );
}
