import { useEffect, useRef } from 'react';
import { Bell, AlertTriangle, Zap, Battery, Activity, Info, ShieldAlert } from 'lucide-react';

const TYPE_CONFIG = {
  curtailment:       { icon: <Zap size={13} />,           color: 'text-orange-400', bg: 'bg-orange-900/20 border-orange-700/30' },
  curtailment_risk:  { icon: <AlertTriangle size={13} />,  color: 'text-yellow-400', bg: 'bg-yellow-900/20 border-yellow-700/30' },
  frequency_deviation:{ icon: <Activity size={13} />,      color: 'text-red-400',    bg: 'bg-red-900/20 border-red-700/30' },
  battery_low:       { icon: <Battery size={13} />,        color: 'text-red-400',    bg: 'bg-red-900/30 border-red-600/40' },
  manual_override:   { icon: <Info size={13} />,           color: 'text-blue-400',   bg: 'bg-blue-900/20 border-blue-700/30' },
  default:           { icon: <Bell size={13} />,           color: 'text-purple-400', bg: 'bg-purple-900/20 border-purple-700/30' },
};

const SEVERITY_LABEL = {
  critical: { text: 'CRITICAL', cls: 'text-red-400 bg-red-900/40' },
  warning:  { text: 'WARNING',  cls: 'text-yellow-400 bg-yellow-900/40' },
  info:     { text: 'INFO',     cls: 'text-blue-400 bg-blue-900/40' },
};

function NotificationItem({ notif }) {
  const cfg   = TYPE_CONFIG[notif.type] ?? TYPE_CONFIG.default;
  const sev   = SEVERITY_LABEL[notif.severity] ?? SEVERITY_LABEL.info;
  const time  = notif.simulation_hour != null
    ? `${String(Math.floor(notif.simulation_hour)).padStart(2, '0')}:${String(Math.round((notif.simulation_hour % 1) * 60)).padStart(2, '0')}`
    : '--:--';

  return (
    <div className={`flex items-start gap-2 p-2 rounded-lg border ${cfg.bg} mb-1.5`}>
      <div className={`mt-0.5 shrink-0 ${cfg.color}`}>{cfg.icon}</div>
      <div className="flex-1 min-w-0">
        <p className="text-gray-200 text-xs leading-tight break-words">{notif.message}</p>
        <div className="flex items-center gap-1.5 mt-1">
          <span className="text-gray-500 text-xs font-mono">{time}</span>
          <span className={`text-xs px-1 rounded font-medium ${sev.cls}`}>{sev.text}</span>
        </div>
      </div>
    </div>
  );
}

export default function NotificationFeed({ notifications = [] }) {
  const scrollRef = useRef(null);

  // Auto-scroll to top (newest) when notifications change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [notifications.length]);

  return (
    <div className="bg-gray-900/80 border border-gray-700/50 rounded-xl p-3 flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-purple-400" />
          <span className="text-white font-bold text-sm">Events</span>
        </div>
        <span className="text-gray-500 text-xs bg-gray-800 px-2 py-0.5 rounded-full">
          {notifications.length}
        </span>
      </div>

      {/* Feed */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto space-y-0 pr-0.5 scrollbar-thin scrollbar-thumb-gray-700">
        {notifications.length === 0 ? (
          <div className="text-center text-gray-600 text-sm py-6">
            <Bell size={24} className="mx-auto mb-2 opacity-30" />
            <p>No events yet</p>
            <p className="text-xs mt-1">Start the simulation to see live events</p>
          </div>
        ) : (
          notifications.slice(0, 50).map((n, i) => (
            <NotificationItem key={n.id ?? i} notif={n} />
          ))
        )}
      </div>
    </div>
  );
}
