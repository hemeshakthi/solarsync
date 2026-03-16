import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

const SEVERITY_STYLES = {
  high:   'border-red-600/50    bg-red-900/15    text-red-300',
  medium: 'border-yellow-600/50 bg-yellow-900/15 text-yellow-300',
  low:    'border-green-600/50  bg-green-900/15  text-green-300',
  none:   'border-gray-700/40   bg-gray-800/30   text-white',
};

const SEVERITY_BADGE = {
  high:   'bg-red-400/20    text-red-300    border-red-500/30',
  medium: 'bg-yellow-400/20 text-yellow-300 border-yellow-500/30',
  low:    'bg-green-400/20  text-green-300  border-green-500/30',
  none:   '',
};

/**
 * KPICard
 *
 * Props:
 *   title     – string
 *   value     – string | number
 *   unit      – string (optional suffix, e.g. "%", "MW")
 *   trend     – "up" | "down" | "stable" | null
 *   severity  – "high" | "medium" | "low" | "none"
 *   icon      – ReactNode
 *   subtitle  – string (optional secondary line)
 */
export default function KPICard({ title, value, unit, trend, severity = 'none', icon, subtitle }) {
  const cardCls  = SEVERITY_STYLES[severity] ?? SEVERITY_STYLES.none;
  const badgeCls = SEVERITY_BADGE[severity];

  const TrendIcon =
    trend === 'up'     ? TrendingUp   :
    trend === 'down'   ? TrendingDown :
    trend === 'stable' ? Minus        : null;

  const trendColor =
    trend === 'up'   ? 'text-red-400'   :
    trend === 'down' ? 'text-green-400' : 'text-gray-400';

  return (
    <div className={`border rounded-2xl p-5 flex flex-col gap-2 shadow-lg hover:shadow-xl transition-all ${cardCls}`}>
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-gray-400">
          {icon && <span className="text-base">{icon}</span>}
          <span className="text-xs font-medium uppercase tracking-wider">{title}</span>
        </div>
        {severity !== 'none' && (
          <span className={`text-xs px-1.5 py-0.5 rounded border font-medium ${badgeCls}`}>
            {severity.toUpperCase()}
          </span>
        )}
      </div>

      {/* Value */}
      <div className="flex items-end gap-2">
        <span className="text-3xl font-bold font-mono leading-none">
          {value}
        </span>
        {unit && <span className="text-sm text-gray-400 mb-0.5">{unit}</span>}
        {TrendIcon && (
          <span className={`ml-auto ${trendColor}`}>
            <TrendIcon size={18} />
          </span>
        )}
      </div>

      {/* Subtitle */}
      {subtitle && (
        <p className="text-xs text-gray-500">{subtitle}</p>
      )}
    </div>
  );
}
