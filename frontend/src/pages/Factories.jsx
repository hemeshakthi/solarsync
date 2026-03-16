import { useState, useEffect, useRef, useCallback } from 'react';
import { Factory, Zap, Battery, IndianRupee, Bell, Plus, Minus, Play, Pause } from 'lucide-react';
import { useSimulation }      from '../context/SimulationContext';
import { useSimulationStore } from '../store/simulationStore';
import { useAuditStore }      from '../store/auditStore';
import NotifyFactoriesModal   from '../components/modals/NotifyFactoriesModal';
import toast from 'react-hot-toast';

// ── Themes & Lookups ──────────────────────────────────────────────────────────

const FACTORY_THEME = [
  { border: 'border-blue-700/40',   bg: 'bg-blue-950/30',   accent: 'text-blue-300',   bar: 'bg-blue-400',   },
  { border: 'border-cyan-700/40',   bg: 'bg-cyan-950/30',   accent: 'text-cyan-300',   bar: 'bg-cyan-400',   },
  { border: 'border-indigo-700/40', bg: 'bg-indigo-950/30', accent: 'text-indigo-300', bar: 'bg-indigo-400', },
];
function machineHint(name) {
  const n = name.toLowerCase();
  if (n.includes('chill') || n.includes('cool')) return 'Cooling load — flexible during peak solar';
  if (n.includes('pump')  || n.includes('water')) return 'Fill tanks during solar peak hours';
  if (n.includes('compr') || n.includes('air'))   return 'Build pressure storage for later use';
  if (n.includes('ev')    || n.includes('charg')) return 'Charge vehicles during cheap solar hours';
  return 'Flexible industrial load';
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function computeDisplayLoad(factory, myStates) {
  const base = factory.base_load_mw ?? 0;
  let flex = 0;
  Object.entries(factory.flexible_loads ?? {}).forEach(([name, load]) => {
    const ms = myStates?.[name];
    flex += ms != null ? ms.displayMw : (load.current_mw ?? 0);
  });
  return base + flex;
}

function computeFlexUsedPct(factory, myStates) {
  const cap = factory.flexible_capacity_mw ?? 0;
  if (cap <= 0) return 0;
  let flex = 0;
  Object.entries(factory.flexible_loads ?? {}).forEach(([name, load]) => {
    const ms = myStates?.[name];
    flex += ms != null ? ms.displayMw : (load.current_mw ?? 0);
  });
  return Math.min(100, (flex / cap) * 100);
}

// ── Sub-components ────────────────────────────────────────────────────────────

function ProgressBar({ value, max, color }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="w-full bg-gray-700/60 rounded-full h-1.5">
      <div className={`${color} h-1.5 rounded-full transition-all duration-700`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function MachineRow({ name, liveMw, maxMw, ms, onIncrease, onDecrease, onToggle, barColor }) {
  const displayMw    = ms?.displayMw    ?? liveMw;
  const targetMw     = ms?.targetMw     ?? displayMw;
  const isRamping    = ms?.isRamping    ?? false;
  const cooldownLeft = ms?.cooldownLeft ?? 0;
  const running      = displayMw > 0.1;
  const locked       = isRamping || cooldownLeft > 0;
  const step         = Math.max(1, Math.round(maxMw * 0.1));

  return (
    <div className="bg-black/20 rounded-xl p-3">
      {/* Name + status */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div>
            <div className="text-gray-300 text-xs font-medium leading-tight">{name}</div>
            <div className="text-gray-600 text-xs">{machineHint(name)}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-white font-mono font-bold text-sm">
            {isRamping
              ? `→ ${targetMw.toFixed(1)}`
              : displayMw.toFixed(1)
            } MW
          </span>
          {isRamping ? (
            <span className="text-xs px-1.5 py-0.5 rounded font-medium bg-yellow-400/20 text-yellow-400 animate-pulse">
              RAMP
            </span>
          ) : cooldownLeft > 0 ? (
            <span className="text-xs px-1.5 py-0.5 rounded font-medium bg-orange-400/20 text-orange-400">
              {cooldownLeft}s
            </span>
          ) : (
            <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
              running ? 'bg-green-400/20 text-green-400' : 'bg-gray-700/60 text-gray-500'
            }`}>
              {running ? 'RUNNING' : 'IDLE'}
            </span>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="mb-2">
        {isRamping ? (
          <>
            <div className="w-full bg-gray-700/60 rounded-full h-1.5 overflow-hidden">
              <div
                className="h-1.5 rounded-full bg-yellow-400"
                style={{ animation: 'rampFill 2s linear forwards' }}
              />
            </div>
            <div className="text-gray-600 text-xs mt-0.5">
              Ramping to {targetMw.toFixed(1)} MW…
            </div>
          </>
        ) : (
          <>
            <ProgressBar
              value={displayMw}
              max={maxMw}
              color={cooldownLeft > 0 ? 'bg-orange-400/70' : barColor}
            />
            <div className="flex justify-between text-gray-600 text-xs mt-0.5">
              <span>0 MW</span>
              <span>Max {maxMw} MW</span>
            </div>
          </>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2 flex-wrap">
        {locked ? (
          <span className="text-xs text-gray-600 italic">
            {isRamping ? 'Ramping — please wait…' : `Cooldown: ${cooldownLeft}s remaining`}
          </span>
        ) : running ? (
          <>
            <button
              onClick={onDecrease}
              disabled={displayMw <= 0}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 bg-gray-700/60 hover:bg-gray-600/60 disabled:opacity-30 disabled:cursor-not-allowed text-gray-300 rounded-lg border border-gray-600/40 transition-all"
            >
              <Minus size={11} /> {step} MW
            </button>
            <button
              onClick={onIncrease}
              disabled={displayMw >= maxMw}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 bg-green-700/30 hover:bg-green-600/40 disabled:opacity-30 disabled:cursor-not-allowed text-green-300 rounded-lg border border-green-600/30 transition-all"
            >
              <Plus size={11} /> {step} MW
            </button>
            <button
              onClick={onToggle}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 bg-orange-700/20 hover:bg-orange-600/30 text-orange-300 rounded-lg border border-orange-600/30 transition-all"
            >
              <Pause size={11} /> Stop
            </button>
          </>
        ) : (
          <button
            onClick={onToggle}
            className="flex items-center gap-1 text-xs px-3 py-1.5 bg-blue-700/30 hover:bg-blue-600/40 text-blue-300 rounded-lg border border-blue-600/30 transition-all font-medium"
          >
            <Play size={11} /> Start Now
          </button>
        )}
        {ms != null && !locked && (
          <span className="text-xs text-yellow-500/70 ml-auto">manual</span>
        )}
      </div>
    </div>
  );
}

// ── Factory Card ──────────────────────────────────────────────────────────────

function FactoryCard({ factory, index, myStates, onRamp, onNotify, notified }) {
  const c = FACTORY_THEME[index] ?? FACTORY_THEME[0];
  const {
    name = 'Factory',
    base_load_mw = 0,
    flexible_capacity_mw = 0,
    load_factor_pct = 0,
    total_savings_today_inr = 0,
    solar_energy_accepted_mwh = 0,
    flexible_loads = {},
    battery = null,
  } = factory;

  const displayLoad = computeDisplayLoad(factory, myStates);
  const flexUsedPct = computeFlexUsedPct(factory, myStates);
  const maxLoad     = base_load_mw + flexible_capacity_mw;
  const absorbing   = solar_energy_accepted_mwh > 0;

  const act = (loadName, liveMw, maxMw, delta) => {
    const ms      = myStates?.[loadName];
    const current = ms?.displayMw ?? liveMw;
    const step    = Math.max(1, Math.round(maxMw * 0.1));
    onRamp(name, loadName, current + delta * step, liveMw, maxMw, step);
  };

  const toggle = (loadName, liveMw, maxMw) => {
    const ms      = myStates?.[loadName];
    const current = ms?.displayMw ?? liveMw;
    const step    = Math.max(1, Math.round(maxMw * 0.1));
    const target  = current > 0.1 ? 0 : maxMw * 0.5;
    onRamp(name, loadName, target, liveMw, maxMw, step);
  };

  return (
    <div className={`${c.bg} border ${c.border} rounded-xl p-4 flex flex-col gap-3`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div>
            <h3 className={`${c.accent} font-bold text-sm`}>{name}</h3>
            <p className="text-gray-500 text-xs">Base: {base_load_mw} MW</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {absorbing && (
            <span className="text-xs px-1.5 py-0.5 rounded-full bg-green-400/20 text-green-300 border border-green-500/30">
              ABSORBING
            </span>
          )}
          {notified && (
            <span className="text-xs px-1.5 py-0.5 rounded-full bg-purple-400/20 text-purple-300 border border-purple-500/30">
              Notified
            </span>
          )}
          <button
            onClick={() => onNotify(name)}
            disabled={notified}
            className={`flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border transition-all ${
              notified
                ? 'bg-gray-700/40 text-gray-600 border-gray-700/30 cursor-default'
                : 'bg-purple-400/10 text-purple-300 border-purple-500/30 hover:bg-purple-400/20'
            }`}
          >
            <Bell size={11} /> Notify
          </button>
        </div>
      </div>

      {/* Total load bar */}
      <div>
        <div className="flex justify-between text-xs text-gray-400 mb-1">
          <span>Total load</span>
          <span className="font-mono text-white">{displayLoad.toFixed(0)} / {maxLoad.toFixed(0)} MW</span>
        </div>
        <ProgressBar value={displayLoad} max={maxLoad} color={c.bar} />
        <div className="flex justify-between text-xs mt-0.5">
          <span className="text-gray-500">Load factor: {load_factor_pct.toFixed(1)}%</span>
          <span className={c.accent}>Flex: {flexUsedPct.toFixed(0)}% used</span>
        </div>
      </div>

      {/* Machine controls */}
      {Object.keys(flexible_loads).length > 0 && (
        <div className="space-y-2">
          <p className="text-gray-500 text-xs font-medium uppercase tracking-wider">Flexible Machines</p>
          {Object.entries(flexible_loads).map(([loadName, load]) => (
            <MachineRow
              key={loadName}
              name={loadName}
              liveMw={load.current_mw ?? 0}
              maxMw={load.max_mw ?? 10}
              ms={myStates?.[loadName] ?? null}
              barColor={c.bar}
              onIncrease={() => act(loadName, load.current_mw ?? 0, load.max_mw ?? 10, +1)}
              onDecrease={() => act(loadName, load.current_mw ?? 0, load.max_mw ?? 10, -1)}
              onToggle={()   => toggle(loadName, load.current_mw ?? 0, load.max_mw ?? 10)}
            />
          ))}
        </div>
      )}

      {/* Footer metrics */}
      <div className="flex flex-wrap gap-2 pt-1 border-t border-white/5">
        {battery && (
          <div className="flex items-center gap-1 text-green-400 bg-green-900/20 rounded px-2 py-1 text-xs">
            <Battery size={11} />
            <span className="font-mono">{battery.soc_percent.toFixed(0)}% SoC</span>
          </div>
        )}
        <div className="flex items-center gap-1 text-yellow-400 bg-yellow-900/20 rounded px-2 py-1 text-xs">
          <IndianRupee size={11} />
          <span className="font-mono">₹{(total_savings_today_inr / 1000).toFixed(1)}K saved</span>
        </div>
        {solar_energy_accepted_mwh > 0 && (
          <div className="flex items-center gap-1 text-blue-400 bg-blue-900/20 rounded px-2 py-1 text-xs">
            <Zap size={11} />
            <span className="font-mono">{solar_energy_accepted_mwh.toFixed(1)} MWh solar</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Factories() {
  const { factories }                      = useSimulation();
  const { factoryNotified, notifyFactory } = useSimulationStore();
  const addLog                             = useAuditStore((s) => s.addLog);

  // machineStates[factoryName][machineName] = { displayMw, targetMw, isRamping, cooldownLeft }
  const [machineStates, setMachineStates] = useState({});
  const [notifyModal, setNotifyModal]     = useState({ open: false, factory: null });
  const rampTimers = useRef({});

  // 1-second cooldown ticker
  useEffect(() => {
    const id = setInterval(() => {
      setMachineStates(prev => {
        let changed = false;
        const next = Object.fromEntries(
          Object.entries(prev).map(([fn, machines]) => [
            fn,
            Object.fromEntries(
              Object.entries(machines).map(([mn, ms]) => {
                if (ms.cooldownLeft > 0) {
                  changed = true;
                  return [mn, { ...ms, cooldownLeft: ms.cooldownLeft - 1 }];
                }
                return [mn, ms];
              })
            ),
          ])
        );
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Cleanup ramp timers on unmount
  useEffect(() => {
    return () => { Object.values(rampTimers.current).forEach(clearTimeout); };
  }, []);

  const triggerRamp = useCallback((factoryName, machineName, rawTarget, liveMw, maxMw, step) => {
    // Use functional update to safely read current state and guard against locked machines
    setMachineStates(prev => {
      const ms = prev[factoryName]?.[machineName];
      if (ms?.isRamping || (ms?.cooldownLeft ?? 0) > 0) return prev; // locked — ignore click

      const clamped = Math.min(maxMw, Math.max(0, rawTarget));
      const key     = `${factoryName}::${machineName}`;

      // Cancel any stale timer
      if (rampTimers.current[key]) clearTimeout(rampTimers.current[key]);

      // Schedule ramp completion after 2 seconds
      rampTimers.current[key] = setTimeout(() => {
        const cooldown = Math.max(5, Math.ceil(step * 2)); // ≥5s, scales with step size
        setMachineStates(p => ({
          ...p,
          [factoryName]: {
            ...(p[factoryName] ?? {}),
            [machineName]: {
              displayMw: clamped, targetMw: clamped,
              isRamping: false, cooldownLeft: cooldown,
            },
          },
        }));
        addLog('Machine Load Override', {
          factory: factoryName, machine: machineName,
          setpoint: `${clamped.toFixed(1)} MW`,
        });
        toast.success(`${machineName}: ${clamped.toFixed(1)} MW`, { duration: 1500 });
        delete rampTimers.current[key];
      }, 2000);

      // Immediately show ramping state
      return {
        ...prev,
        [factoryName]: {
          ...(prev[factoryName] ?? {}),
          [machineName]: {
            displayMw:    prev[factoryName]?.[machineName]?.displayMw ?? liveMw,
            targetMw:     clamped,
            isRamping:    true,
            cooldownLeft: 0,
          },
        },
      };
    });
  }, [addLog]);

  const handleNotify = (factoryName) => setNotifyModal({ open: true, factory: factoryName });

  const handleNotifySend = (factoryName, message) => {
    notifyFactory(factoryName);
    addLog('Factory Notification Sent', { factory: factoryName, message: message.slice(0, 60) });
    toast.success(`Notification sent to ${factoryName}`);
    setNotifyModal({ open: false, factory: null });
  };

  // Page-level totals using machine state overrides
  const totalLoad    = factories.reduce((s, f) => s + computeDisplayLoad(f, machineStates[f.name]), 0);
  const totalSavings = factories.reduce((s, f) => s + (f.total_savings_today_inr ?? 0), 0);
  const totalSolar   = factories.reduce((s, f) => s + (f.solar_energy_accepted_mwh ?? 0), 0);

  const activeOverrides = Object.values(machineStates)
    .flatMap(machines => Object.values(machines)).length;

  return (
    <div className="p-4 max-w-7xl">
      <style>{`@keyframes rampFill { from { width: 0% } to { width: 100% } }`}</style>

      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-white font-bold text-lg flex items-center gap-2">
            <Factory size={20} className="text-blue-400" /> Factory Management
          </h1>
          <p className="text-gray-500 text-xs mt-0.5">
            Interactive machine controls — adjust flexible industrial loads with ramp simulation
            {activeOverrides > 0 && (
              <span className="ml-2 text-yellow-400">
                · {activeOverrides} manual override{activeOverrides > 1 ? 's' : ''} active
              </span>
            )}
          </p>
        </div>
        {activeOverrides > 0 && (
          <button
            onClick={() => { setMachineStates({}); toast('All overrides cleared'); }}
            className="text-xs text-gray-500 hover:text-yellow-400 border border-gray-700/40 hover:border-yellow-500/30 rounded-lg px-3 py-1.5 transition-all"
          >
            Reset all overrides
          </button>
        )}
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="bg-blue-900/20 border border-blue-700/30 rounded-xl p-3 text-center">
          <div className="text-blue-300 font-mono font-bold text-xl">{totalLoad.toFixed(0)}</div>
          <div className="text-blue-500 text-xs mt-0.5">MW Total Load</div>
        </div>
        <div className="bg-yellow-900/20 border border-yellow-700/30 rounded-xl p-3 text-center">
          <div className="text-yellow-300 font-mono font-bold text-xl">₹{(totalSavings / 1000).toFixed(1)}K</div>
          <div className="text-yellow-500 text-xs mt-0.5">Total Savings Today</div>
        </div>
        <div className="bg-green-900/20 border border-green-700/30 rounded-xl p-3 text-center">
          <div className="text-green-300 font-mono font-bold text-xl">{totalSolar.toFixed(1)}</div>
          <div className="text-green-500 text-xs mt-0.5">MWh Solar Absorbed</div>
        </div>
      </div>

      {/* Factory cards */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {factories.length > 0
          ? factories.map((f, i) => (
            <FactoryCard
              key={i}
              factory={f}
              index={i}
              myStates={machineStates[f.name] ?? {}}
              onRamp={triggerRamp}
              onNotify={handleNotify}
              notified={!!factoryNotified[f.name]}
            />
          ))
          : (
            <p className="text-gray-600 text-sm col-span-3 py-16 text-center">
              Waiting for factory data — start the simulation
            </p>
          )
        }
      </div>

      <NotifyFactoriesModal
        open={notifyModal.open}
        factory={notifyModal.factory}
        onClose={() => setNotifyModal({ open: false, factory: null })}
        onSend={handleNotifySend}
      />
    </div>
  );
}
