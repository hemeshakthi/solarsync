import { useState, useEffect, useRef } from 'react';
import { Battery, Thermometer, Wind, Droplets, Zap, X, CheckCircle } from 'lucide-react';
import { useSimulation }      from '../context/SimulationContext';
import { useSimulationStore } from '../store/simulationStore';
import { useAuditStore }      from '../store/auditStore';
import toast from 'react-hot-toast';

// ── Inline action modal ───────────────────────────────────────────────────────

function ActionModal({ config, onClose }) {
  const [step,     setStep]     = useState(0);
  const [progress, setProgress] = useState(0);
  const [done,     setDone]     = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!config) return;
    setStep(0); setProgress(0); setDone(false);

    const totalMs   = 2200;
    const tickMs    = 40;
    const ticks     = totalMs / tickMs;
    let   elapsed   = 0;

    timerRef.current = setInterval(() => {
      elapsed += 1;
      const pct = Math.min(100, (elapsed / ticks) * 100);
      setProgress(pct);
      setStep(Math.min(config.steps.length - 1, Math.floor((elapsed / ticks) * config.steps.length)));

      if (elapsed >= ticks) {
        clearInterval(timerRef.current);
        setProgress(100);
        setStep(config.steps.length - 1);
        setDone(true);
        config.onDone();
      }
    }, tickMs);

    return () => clearInterval(timerRef.current);
  }, [config]);

  if (!config) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-gray-900 border border-gray-700/60 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-white font-bold text-sm">{config.title}</h3>
          {done && (
            <button onClick={onClose} className="text-gray-500 hover:text-gray-300 transition-colors">
              <X size={16} />
            </button>
          )}
        </div>

        {/* Progress bar */}
        <div className="mb-4">
          <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
            <div
              className={`h-2 rounded-full transition-none ${done ? 'bg-green-400' : config.barColor ?? 'bg-blue-400'}`}
              style={{ width: `${progress.toFixed(0)}%`, transition: 'width 40ms linear' }}
            />
          </div>
          <div className="flex justify-between text-xs text-gray-500 mt-1">
            <span>{done ? '✓ Complete' : config.steps[step]}</span>
            <span>{progress.toFixed(0)}%</span>
          </div>
        </div>

        {/* Step list */}
        <div className="space-y-1.5 mb-4">
          {config.steps.map((s, i) => (
            <div key={i} className={`flex items-center gap-2 text-xs transition-colors ${
              i < step  ? 'text-green-400'
              : i === step && !done ? 'text-white'
              : done && i === config.steps.length - 1 ? 'text-green-400'
              : 'text-gray-600'
            }`}>
              <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                {(i < step || (done && i === config.steps.length - 1)) ? (
                  <CheckCircle size={12} className="text-green-400" />
                ) : (
                  <span className={`w-1.5 h-1.5 rounded-full ${i === step && !done ? 'bg-blue-400 animate-pulse' : 'bg-gray-700'}`} />
                )}
              </span>
              {s}
            </div>
          ))}
        </div>

        {done && (
          <button
            onClick={onClose}
            className="w-full py-2 text-xs font-medium bg-green-500/20 text-green-300 border border-green-500/30 rounded-lg hover:bg-green-500/30 transition-all"
          >
            Done
          </button>
        )}
      </div>
    </div>
  );
}

// ── Progress bar ──────────────────────────────────────────────────────────────

function ProgressBar({ value, max = 100, color = 'bg-green-400' }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className="w-full bg-gray-700 rounded-full h-3">
      <div
        className={`${color} h-3 rounded-full transition-all duration-700`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ── Storage card ──────────────────────────────────────────────────────────────

function StorageCard({ icon, title, subtitle, soc, color, border, bg, stats, mode, actions }) {
  const barColor = soc > 70 ? 'bg-green-400' : soc > 30 ? 'bg-yellow-400' : 'bg-red-400';
  return (
    <div className={`${bg} border ${border} rounded-xl p-4 flex flex-col gap-3`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-black/20">{icon}</div>
          <div>
            <h3 className="text-white font-semibold text-sm">{title}</h3>
            <p className="text-gray-500 text-xs">{subtitle}</p>
          </div>
        </div>
        {mode && (
          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${color === 'text-green-400'
            ? 'bg-green-400/15 text-green-300'
            : color === 'text-yellow-400' ? 'bg-yellow-400/15 text-yellow-300'
            : color === 'text-orange-400' ? 'bg-orange-400/15 text-orange-300'
            : color === 'text-sky-400' ? 'bg-sky-400/15 text-sky-300'
            : 'bg-blue-400/15 text-blue-300'}`}
          >
            {mode}
          </span>
        )}
      </div>

      {/* SoC bar */}
      <div>
        <div className="flex justify-between text-xs text-gray-400 mb-1.5">
          <span>Capacity / Level</span>
          <span className={`font-mono font-bold ${color}`}>{soc.toFixed(1)}%</span>
        </div>
        <ProgressBar value={soc} max={100} color={barColor} />
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-2">
        {stats.map((s) => (
          <div key={s.label} className="bg-black/20 rounded-lg p-2">
            <div className="text-gray-500 text-xs">{s.label}</div>
            <div className={`font-mono font-bold text-sm mt-0.5 ${s.color ?? 'text-white'}`}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Action buttons */}
      {actions && actions.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1 border-t border-white/5">
          {actions.map((a) => (
            <button
              key={a.label}
              onClick={a.onClick}
              disabled={a.disabled}
              className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium transition-all ${
                a.disabled
                  ? 'opacity-40 cursor-not-allowed bg-gray-800/40 text-gray-500 border-gray-700/30'
                  : a.variant === 'danger'
                    ? 'bg-red-500/15 text-red-300 border-red-500/30 hover:bg-red-500/25'
                    : a.variant === 'warning'
                      ? 'bg-orange-500/15 text-orange-300 border-orange-500/30 hover:bg-orange-500/25'
                      : 'bg-blue-500/15 text-blue-300 border-blue-500/30 hover:bg-blue-500/25'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Storage() {
  const { solarFarm, factories } = useSimulation();
  const { batteryMode }          = useSimulationStore();
  const addLog                   = useAuditStore((s) => s.addLog);

  // ── Storage unit state ────────────────────────────────────────────────────
  const farmSoc  = solarFarm?.soc_percent      ?? 50;
  const farmTemp = solarFarm?.battery_temperature ?? 28;

  const [battery, setBattery] = useState({ soc: farmSoc });
  const [thermal, setThermal] = useState({ soc: 62, temp: 4,  cycles: 12 });
  const [air,     setAir]     = useState({ soc: 40, bar: 6 });
  const [water,   setWater]   = useState({ soc: 65, litres: 500_000 });

  // Keep battery soc in sync with live server data (unless overridden)
  const batteryOverridden = useRef(false);
  useEffect(() => {
    if (!batteryOverridden.current) {
      setBattery(prev => ({ ...prev, soc: solarFarm?.soc_percent ?? prev.soc }));
    }
  }, [solarFarm?.soc_percent]);

  // Factory batteries
  const factoryBatteries = factories
    .filter((f) => f.battery)
    .map((f) => ({ name: f.name, ...f.battery }));

  // ── Modal state ────────────────────────────────────────────────────────────
  const [modal, setModal] = useState(null);
  const closeModal = () => setModal(null);

  // ── Action helpers ─────────────────────────────────────────────────────────
  const openCharge = () => setModal({
    title: 'Charging Battery Bank',
    barColor: 'bg-green-400',
    steps: [
      'Verifying grid connection…',
      'Setting charge rate to 25 MW…',
      'Activating BMS charge relay…',
      '✓ Charging at 25 MW',
    ],
    onDone: () => {
      batteryOverridden.current = true;
      setBattery(prev => ({ soc: Math.min(100, prev.soc + 8) }));
      addLog('Battery Charge Initiated', { rate: '25 MW', unit: 'Solar Farm Battery' });
      toast.success('Battery charging at 25 MW');
    },
  });

  const openDischarge = () => setModal({
    title: 'Discharging Battery Bank',
    barColor: 'bg-orange-400',
    steps: [
      'Checking load demand…',
      'Setting discharge rate to 20 MW…',
      'Activating inverter output…',
      '✓ Discharging at 20 MW',
    ],
    onDone: () => {
      batteryOverridden.current = true;
      setBattery(prev => ({ soc: Math.max(0, prev.soc - 7) }));
      addLog('Battery Discharge Initiated', { rate: '20 MW', unit: 'Solar Farm Battery' });
      toast.success('Battery discharging at 20 MW');
    },
  });

  const openOvercool = () => setModal({
    title: 'Thermal Overcool Mode',
    barColor: 'bg-blue-400',
    steps: [
      'Engaging additional compressors…',
      'Lowering setpoint to 2 °C…',
      'Circulating coolant through molten salt loop…',
      '✓ Overcool active — storing extra thermal energy',
    ],
    onDone: () => {
      setThermal(prev => ({
        soc:    Math.min(100, prev.soc + 7),
        temp:   Math.max(-5, prev.temp - 2),
        cycles: prev.cycles + 1,
      }));
      addLog('Thermal Overcool Activated', { newSetpoint: '2 °C', unit: 'Thermal Cold Storage' });
      toast.success('Thermal overcool activated');
    },
  });

  const openBuildPressure = () => setModal({
    title: 'Building Air Pressure',
    barColor: 'bg-sky-400',
    steps: [
      'Spinning up compressor array…',
      'Injecting into underground cavern…',
      'Monitoring pressure sensors…',
      '✓ Pressure increased by 1 bar',
    ],
    onDone: () => {
      setAir(prev => ({
        soc: Math.min(100, prev.soc + 10),
        bar: Math.min(10, prev.bar + 1),
      }));
      addLog('Air Pressure Build', { unit: 'Compressed Air Storage' });
      toast.success('Pressure increased to ' + (air.bar + 1) + ' bar');
    },
  });

  const openReleasePressure = () => setModal({
    title: 'Releasing Compressed Air',
    barColor: 'bg-orange-400',
    steps: [
      'Opening release valves…',
      'Routing through expansion turbine…',
      'Generating electricity…',
      '✓ Air released — 8 MW to grid',
    ],
    onDone: () => {
      setAir(prev => ({
        soc: Math.max(0, prev.soc - 10),
        bar: Math.max(0, prev.bar - 1),
      }));
      addLog('Air Pressure Released', { output: '8 MW', unit: 'Compressed Air Storage' });
      toast.success('Air released — 8 MW to grid');
    },
  });

  const openFillWater = () => setModal({
    title: 'Filling Water Tanks',
    barColor: 'bg-blue-400',
    steps: [
      'Activating pump station…',
      'Pumping water to upper reservoir…',
      'Verifying water level sensors…',
      '✓ Tanks filled by 50,000 L',
    ],
    onDone: () => {
      setWater(prev => ({
        soc:    Math.min(100, prev.soc + 10),
        litres: Math.min(1_000_000, prev.litres + 50_000),
      }));
      addLog('Water Tanks Filled', { added: '50,000 L', unit: 'Pumped Hydro Storage' });
      toast.success('Water tanks filled +50,000 L');
    },
  });

  // ── Summary totals ─────────────────────────────────────────────────────────
  const totalStoredMwh  = (battery.soc / 100) * 50 + (thermal.soc / 100) * 30 + (air.soc / 100) * 25 + (water.soc / 100) * 15;
  const totalCapacityMwh = 120 + factoryBatteries.length * 20;

  return (
    <div className="p-4 max-w-6xl">
      <div className="mb-5">
        <h1 className="text-white font-bold text-lg flex items-center gap-2">
          <Battery size={20} className="text-green-400" /> Storage Management
        </h1>
        <p className="text-gray-500 text-xs mt-0.5">
          Battery, thermal, compressed air, and pumped water storage — interactive controls
        </p>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="bg-green-900/20 border border-green-700/30 rounded-xl p-3 text-center">
          <div className="text-green-300 font-mono font-bold text-xl">{totalStoredMwh.toFixed(0)}</div>
          <div className="text-green-500 text-xs mt-0.5">MWh Stored</div>
        </div>
        <div className="bg-blue-900/20 border border-blue-700/30 rounded-xl p-3 text-center">
          <div className="text-blue-300 font-mono font-bold text-xl">{totalCapacityMwh}</div>
          <div className="text-blue-500 text-xs mt-0.5">MWh Total Capacity</div>
        </div>
        <div className="bg-yellow-900/20 border border-yellow-700/30 rounded-xl p-3 text-center">
          <div className="text-yellow-300 font-mono font-bold text-xl">
            {((totalStoredMwh / totalCapacityMwh) * 100).toFixed(0)}%
          </div>
          <div className="text-yellow-500 text-xs mt-0.5">System Fill Level</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

        {/* Battery Bank */}
        <StorageCard
          icon={<Battery size={18} className="text-yellow-400" />}
          title="Solar Farm Battery Bank"
          subtitle="50 MWh Li-ion — Ramanathapuram"
          soc={battery.soc}
          color="text-yellow-400"
          border="border-yellow-700/30"
          bg="bg-yellow-900/10"
          mode={batteryMode.toUpperCase()}
          stats={[
            { label: 'Temperature',   value: `${farmTemp.toFixed(1)} °C`, color: farmTemp > 40 ? 'text-red-400' : 'text-white' },
            { label: 'Control Mode',  value: batteryMode,                  color: 'text-yellow-300' },
            { label: 'Output',        value: `${(solarFarm?.current_output_mw ?? 0).toFixed(0)} MW` },
            { label: 'Capacity',      value: '50 MWh' },
          ]}
          actions={[
            { label: 'Charge 25 MW',    onClick: openCharge,    disabled: battery.soc >= 98, variant: 'default' },
            { label: 'Discharge 20 MW', onClick: openDischarge, disabled: battery.soc <= 5,  variant: 'warning' },
          ]}
        />

        {/* Thermal Cold Storage */}
        <StorageCard
          icon={<Thermometer size={18} className="text-orange-400" />}
          title="Thermal Cold Storage"
          subtitle="30 MWh molten salt — simulated"
          soc={thermal.soc}
          color="text-orange-400"
          border="border-orange-700/30"
          bg="bg-orange-900/10"
          mode="STANDBY"
          stats={[
            { label: 'Temperature',  value: `${thermal.temp} °C`,          color: thermal.temp < 0 ? 'text-blue-400' : 'text-orange-300' },
            { label: 'Efficiency',   value: '94.2%' },
            { label: 'Cycles',       value: String(thermal.cycles) },
            { label: 'Capacity',     value: '30 MWh' },
          ]}
          actions={[
            { label: 'Overcool',  onClick: openOvercool, disabled: thermal.soc >= 95, variant: 'default' },
          ]}
        />

        {/* Compressed Air */}
        <StorageCard
          icon={<Wind size={18} className="text-sky-400" />}
          title="Compressed Air Storage"
          subtitle="25 MWh underground cavern — simulated"
          soc={air.soc}
          color="text-sky-400"
          border="border-sky-700/30"
          bg="bg-sky-900/10"
          mode={air.soc > 60 ? 'CHARGED' : 'CHARGING'}
          stats={[
            { label: 'Pressure',    value: `${air.bar} / 10 bar`, color: 'text-sky-300' },
            { label: 'Efficiency',  value: '89.5%' },
            { label: 'Charge rate', value: air.soc < 80 ? '8 MW' : '0 MW' },
            { label: 'Capacity',    value: '25 MWh' },
          ]}
          actions={[
            { label: 'Build Pressure', onClick: openBuildPressure,   disabled: air.bar >= 10, variant: 'default' },
            { label: 'Release (8 MW)', onClick: openReleasePressure, disabled: air.bar <= 0,  variant: 'warning' },
          ]}
        />

        {/* Pumped Hydro / Water Tanks */}
        <StorageCard
          icon={<Droplets size={18} className="text-blue-400" />}
          title="Pumped Hydro Storage"
          subtitle="15 MWh reservoir — simulated"
          soc={water.soc}
          color="text-blue-400"
          border="border-blue-700/30"
          bg="bg-blue-900/10"
          mode="IDLE"
          stats={[
            { label: 'Water level',  value: `${water.soc}%`,                              color: 'text-blue-300' },
            { label: 'Volume',       value: `${(water.litres / 1000).toFixed(0)}k L` },
            { label: 'Head height',  value: '20 m' },
            { label: 'Capacity',     value: '15 MWh' },
          ]}
          actions={[
            { label: 'Fill Now', onClick: openFillWater, disabled: water.soc >= 95, variant: 'default' },
          ]}
        />

        {/* Factory batteries */}
        {factoryBatteries.map((fb, i) => (
          <StorageCard
            key={i}
            icon={<Zap size={18} className="text-indigo-400" />}
            title={`${fb.name} — Battery`}
            subtitle={`${((fb.capacity_kwh ?? 5000) / 1000).toFixed(1)} MWh factory battery`}
            soc={fb.soc_percent ?? 50}
            color="text-indigo-400"
            border="border-indigo-700/30"
            bg="bg-indigo-900/10"
            stats={[
              { label: 'SoC',      value: `${(fb.soc_percent ?? 50).toFixed(0)}%`,                  color: 'text-indigo-300' },
              { label: 'Capacity', value: `${((fb.capacity_kwh ?? 5000) / 1000).toFixed(1)} MWh` },
            ]}
          />
        ))}
      </div>

      {/* Action modal */}
      <ActionModal config={modal} onClose={closeModal} />
    </div>
  );
}
