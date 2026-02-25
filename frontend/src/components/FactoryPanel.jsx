import { Factory, Battery, IndianRupee, Zap } from 'lucide-react';

const FACTORY_ICONS = ['🏭', '🥛', '❄️'];
const FACTORY_COLORS = [
  { border: 'border-blue-700/40', bg: 'from-blue-900/40 to-blue-950/60', accent: 'text-blue-300', bar: 'bg-blue-400', tag: 'bg-blue-400/20 text-blue-300' },
  { border: 'border-cyan-700/40',  bg: 'from-cyan-900/40 to-cyan-950/60',  accent: 'text-cyan-300',  bar: 'bg-cyan-400',  tag: 'bg-cyan-400/20 text-cyan-300' },
  { border: 'border-indigo-700/40',bg: 'from-indigo-900/40 to-indigo-950/60',accent: 'text-indigo-300',bar:'bg-indigo-400',tag:'bg-indigo-400/20 text-indigo-300'},
];

function MiniBar({ value, max, color }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className="w-full bg-gray-700 rounded-full h-1.5">
      <div className={`${color} h-1.5 rounded-full transition-all duration-700`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function FlexLoad({ name, current_mw, target_mw, max_mw, barColor }) {
  return (
    <div className="py-0.5">
      <div className="flex justify-between text-xs text-gray-400 mb-0.5">
        <span className="truncate w-28">{name}</span>
        <span className="font-mono text-white">{current_mw.toFixed(1)} MW</span>
      </div>
      <MiniBar value={current_mw} max={max_mw} color={barColor} />
    </div>
  );
}

export default function FactoryPanel({ factory, index }) {
  if (!factory) return null;

  const c = FACTORY_COLORS[index] ?? FACTORY_COLORS[0];
  const icon = FACTORY_ICONS[index] ?? '🏭';

  const {
    name = 'Factory',
    base_load_mw = 0,
    current_load_mw = 0,
    flexible_capacity_mw = 0,
    flexible_load_mw = 0,
    load_factor_pct = 0,
    total_savings_today_inr = 0,
    solar_energy_accepted_mwh = 0,
    flexible_loads = {},
    battery = null,
  } = factory;

  const flexUsedPct = flexible_capacity_mw > 0
    ? ((flexible_load_mw / flexible_capacity_mw) * 100).toFixed(0)
    : 0;

  const isAbsorbing = solar_energy_accepted_mwh > 0;

  return (
    <div className={`bg-gradient-to-b ${c.bg} border ${c.border} rounded-xl p-3 flex flex-col gap-2`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xl">{icon}</span>
          <div>
            <h3 className={`${c.accent} font-bold text-xs leading-tight`}>{name}</h3>
            <p className="text-gray-500 text-xs">{base_load_mw} MW base</p>
          </div>
        </div>
        <div className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${
          isAbsorbing ? 'bg-green-400/20 text-green-300' : c.tag
        }`}>
          {isAbsorbing ? '⚡ ABSORBING' : 'IDLE'}
        </div>
      </div>

      {/* Load bar */}
      <div>
        <div className="flex justify-between text-xs text-gray-400 mb-1">
          <span>Total load</span>
          <span className="font-mono text-white font-semibold">
            {current_load_mw.toFixed(0)} / {(base_load_mw + flexible_capacity_mw).toFixed(0)} MW
          </span>
        </div>
        <MiniBar value={current_load_mw} max={base_load_mw + flexible_capacity_mw} color={c.bar} />
        <div className="flex justify-between text-xs mt-0.5">
          <span className="text-gray-500">Load factor: {load_factor_pct.toFixed(1)}%</span>
          <span className={c.accent}>Flex: {flexUsedPct}% used</span>
        </div>
      </div>

      {/* Flexible loads */}
      {Object.keys(flexible_loads).length > 0 && (
        <div className="bg-black/20 rounded-lg p-2 space-y-1">
          {Object.entries(flexible_loads).map(([loadName, load]) => (
            <FlexLoad
              key={loadName}
              name={loadName}
              current_mw={load.current_mw ?? 0}
              target_mw={load.target_mw ?? 0}
              max_mw={load.max_mw ?? 1}
              barColor={c.bar}
            />
          ))}
        </div>
      )}

      {/* Battery + savings row */}
      <div className="flex items-center gap-2 text-xs">
        {battery && (
          <div className="flex items-center gap-1 text-green-400 bg-green-900/20 rounded px-1.5 py-0.5">
            <Battery size={11} />
            <span className="font-mono">{battery.soc_percent.toFixed(0)}%</span>
          </div>
        )}
        <div className="flex items-center gap-1 text-yellow-400 bg-yellow-900/20 rounded px-1.5 py-0.5">
          <IndianRupee size={11} />
          <span className="font-mono">₹{(total_savings_today_inr / 1000).toFixed(1)}K saved</span>
        </div>
        {solar_energy_accepted_mwh > 0 && (
          <div className="flex items-center gap-1 text-blue-400 bg-blue-900/20 rounded px-1.5 py-0.5">
            <Zap size={11} />
            <span className="font-mono">{solar_energy_accepted_mwh.toFixed(1)} MWh solar</span>
          </div>
        )}
      </div>
    </div>
  );
}
