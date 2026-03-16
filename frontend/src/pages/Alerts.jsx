import { useState, useMemo } from 'react';
import { Bell, AlertTriangle, Zap, Battery, Activity, Info, Filter, Clock, X } from 'lucide-react';
import { useSimulation }  from '../context/SimulationContext';
import { useAuditStore }  from '../store/auditStore';

// ── Seeded historical events ──────────────────────────────────────────────────
// These appear even before the simulation starts, giving the page a realistic feel

const SEED_ALERTS = [
  {
    id: 's1', category: 'curtailment', severity: 'critical',
    type: 'curtailment',
    message: 'High curtailment risk — probability 85%. Excess solar generation cannot be absorbed.',
    actionTaken: 'Action Center triggered: Battery charging at 25 MW',
    simHour: 12.57,
    wallTime: '2026-02-26 12:34',
  },
  {
    id: 's2', category: 'curtailment', severity: 'warning',
    type: 'curtailment_risk',
    message: 'Grid congestion at 82% — approaching maximum transmission capacity.',
    actionTaken: 'Notified 3 factories to absorb additional load',
    simHour: 11.25,
    wallTime: '2026-02-26 11:15',
  },
  {
    id: 's3', category: 'deficit', severity: 'warning',
    type: 'frequency_deviation',
    message: 'Cloud cover increasing to 68% — solar output deficit of 200 MW predicted in 18 minutes.',
    actionTaken: 'Battery discharge initiated at 20 MW',
    simHour: 14.25,
    wallTime: '2026-02-26 14:15',
  },
  {
    id: 's4', category: 'system', severity: 'critical',
    type: 'frequency_deviation',
    message: 'Grid frequency deviation detected: 49.82 Hz (threshold: 49.90 Hz).',
    actionTaken: 'Frequency support mode activated — all non-critical loads reduced',
    simHour: 9.33,
    wallTime: '2026-02-26 09:20',
  },
  {
    id: 's5', category: 'system', severity: 'info',
    type: 'manual_override',
    message: 'All systems stable — curtailment 0 MW, frequency 50.01 Hz.',
    actionTaken: 'No action required',
    simHour: 15.75,
    wallTime: '2026-02-26 15:45',
  },
  {
    id: 's6', category: 'system', severity: 'warning',
    type: 'battery_low',
    message: 'Battery SoC below 20% threshold (currently 18%). Risk of insufficient reserve.',
    actionTaken: 'Grid import initiated at 30 MW',
    simHour: 11.17,
    wallTime: '2026-02-26 11:10',
  },
];

// ── Config ────────────────────────────────────────────────────────────────────

const TYPE_CONFIG = {
  curtailment:         { icon: <Zap size={13} />,           label: 'Curtailment'   },
  curtailment_risk:    { icon: <AlertTriangle size={13} />,  label: 'Risk'          },
  frequency_deviation: { icon: <Activity size={13} />,       label: 'Frequency'     },
  battery_low:         { icon: <Battery size={13} />,        label: 'Battery'       },
  manual_override:     { icon: <Info size={13} />,           label: 'Manual'        },
  default:             { icon: <Bell size={13} />,           label: 'Event'         },
};

const SEV_THEME = {
  critical: {
    dot:    'bg-red-400',
    badge:  'text-red-400 bg-red-900/40 border-red-700/40',
    card:   'bg-red-900/10 border-red-700/30',
    label:  'CRITICAL',
  },
  warning: {
    dot:    'bg-yellow-400',
    badge:  'text-yellow-400 bg-yellow-900/40 border-yellow-700/40',
    card:   'bg-yellow-900/10 border-yellow-700/30',
    label:  'WARNING',
  },
  info: {
    dot:    'bg-blue-400',
    badge:  'text-blue-400 bg-blue-900/40 border-blue-700/40',
    card:   'bg-blue-900/10 border-blue-700/30',
    label:  'INFO',
  },
};

const CATEGORY_LABELS = {
  all:         'All',
  curtailment: 'Curtailment',
  deficit:     'Deficit',
  system:      'System',
};

function formatSimTime(h) {
  if (h == null) return '--:--';
  const hour = Math.floor(h % 24);
  const min  = Math.round((h % 1) * 60);
  return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// ── Alert Card ────────────────────────────────────────────────────────────────

function AlertCard({ alert }) {
  const [expanded, setExpanded] = useState(false);
  const sev    = SEV_THEME[alert.severity] ?? SEV_THEME.info;
  const typCfg = TYPE_CONFIG[alert.type] ?? TYPE_CONFIG.default;

  return (
    <div className={`border rounded-xl p-3 flex flex-col gap-2 ${sev.card}`}>
      <div className="flex items-start gap-3">
        {/* Severity dot */}
        <span className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${sev.dot}`} />

        <div className="flex-1 min-w-0">
          {/* Top row */}
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-xs px-1.5 py-0.5 rounded border font-bold ${sev.badge}`}>
                {sev.label}
              </span>
              <span className="text-gray-500 text-xs flex items-center gap-1">
                <Clock size={10} />
                {alert.wallTime ?? formatSimTime(alert.simHour ?? alert.simulation_hour)}
              </span>
              <span className="text-gray-600 text-xs flex items-center gap-1">
                {typCfg.icon} {typCfg.label}
              </span>
            </div>
          </div>

          {/* Message */}
          <p className="text-gray-200 text-sm leading-snug">{alert.message}</p>

          {/* Action taken */}
          {alert.actionTaken && (
            <div className="mt-1.5 flex items-start gap-1 text-xs text-gray-500">
              <span className="shrink-0">→</span>
              <span>{alert.actionTaken}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Alerts() {
  const { notifications } = useSimulation();

  const [catFilter, setCatFilter] = useState('all');
  const [sevFilter, setSevFilter] = useState('all');

  // Map live notifications → unified alert shape
  const liveAlerts = notifications.map((n) => ({
    id:         n.id,
    category:   n.type?.includes('curtailment') ? 'curtailment'
                : n.type?.includes('battery')   ? 'system'
                : n.type?.includes('frequency')  ? 'deficit'
                : 'system',
    severity:   n.severity ?? 'info',
    type:       n.type,
    message:    n.message,
    simHour:    n.simulation_hour,
    wallTime:   null,
    actionTaken: null,
  }));

  const allAlerts = [...liveAlerts, ...SEED_ALERTS];

  const filtered = useMemo(() => {
    return allAlerts.filter((a) => {
      if (catFilter !== 'all' && a.category !== catFilter) return false;
      if (sevFilter !== 'all' && a.severity  !== sevFilter) return false;
      return true;
    });
  }, [allAlerts, catFilter, sevFilter]);

  const counts = {
    critical: allAlerts.filter((a) => a.severity === 'critical').length,
    warning:  allAlerts.filter((a) => a.severity === 'warning').length,
    info:     allAlerts.filter((a) => a.severity === 'info').length,
  };

  return (
    <div className="p-4 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-white font-bold text-lg flex items-center gap-2">
            <Bell size={20} className="text-yellow-400" /> System Alerts
          </h1>
          <p className="text-gray-500 text-xs mt-0.5">
            {allAlerts.length} total events · {liveAlerts.length} from live simulation feed
          </p>
        </div>
      </div>

      {/* Severity summary tiles */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        {(['critical', 'warning', 'info']).map((sev) => {
          const theme = SEV_THEME[sev];
          return (
            <button
              key={sev}
              onClick={() => setSevFilter(sevFilter === sev ? 'all' : sev)}
              className={`rounded-xl p-3 text-center border transition-all ${theme.card} ${
                sevFilter === sev ? 'ring-2 ring-white/20' : 'opacity-80 hover:opacity-100'
              }`}
            >
              <div className={`font-mono font-bold text-xl ${
                sev === 'critical' ? 'text-red-300' : sev === 'warning' ? 'text-yellow-300' : 'text-blue-300'
              }`}>{counts[sev]}</div>
              <div className="text-xs text-gray-500 mt-0.5 capitalize">{sev}</div>
            </button>
          );
        })}
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        {/* Category */}
        <div className="flex items-center gap-1.5">
          <Filter size={12} className="text-gray-500" />
          <span className="text-gray-600 text-xs">Type:</span>
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setCatFilter(key)}
              className={`text-xs px-2.5 py-1 rounded-full border transition-all ${
                catFilter === key
                  ? 'bg-yellow-400/20 text-yellow-300 border-yellow-500/30'
                  : 'bg-gray-800/50 text-gray-500 border-gray-700/40 hover:text-gray-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="w-px h-4 bg-gray-700" />

        {/* Severity */}
        <div className="flex items-center gap-1.5">
          <span className="text-gray-600 text-xs">Severity:</span>
          {['all', 'critical', 'warning', 'info'].map((f) => (
            <button
              key={f}
              onClick={() => setSevFilter(f)}
              className={`text-xs px-2.5 py-1 rounded-full border transition-all ${
                sevFilter === f
                  ? 'bg-yellow-400/20 text-yellow-300 border-yellow-500/30'
                  : 'bg-gray-800/50 text-gray-500 border-gray-700/40 hover:text-gray-300'
              }`}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>

        {(catFilter !== 'all' || sevFilter !== 'all') && (
          <button
            onClick={() => { setCatFilter('all'); setSevFilter('all'); }}
            className="flex items-center gap-1 text-xs text-gray-600 hover:text-gray-400 transition-colors"
          >
            <X size={11} /> Clear filters
          </button>
        )}
      </div>

      {/* Alert list */}
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <div className="text-center py-12">
            <Bell size={32} className="text-gray-700 mx-auto mb-3" />
            <p className="text-gray-600 text-sm">No alerts match current filters</p>
            <p className="text-gray-700 text-xs mt-1">
              Start the simulation to receive live events
            </p>
          </div>
        ) : (
          filtered.slice(0, 120).map((a, i) => (
            <AlertCard key={a.id ?? i} alert={a} />
          ))
        )}
      </div>
    </div>
  );
}
