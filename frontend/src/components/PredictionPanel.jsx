import { AlertTriangle, TrendingUp, TrendingDown, Target, ShieldAlert } from 'lucide-react';

function CircularGauge({ value, label, color, size = 80 }) {
  const radius = (size - 10) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.min(1, Math.max(0, value));
  const dashOffset = circumference * (1 - pct);

  const strokeColor =
    pct < 0.4 ? '#4ade80' :
    pct < 0.7 ? '#facc15' :
    '#f87171';

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2} cy={size / 2} r={radius}
            fill="none" stroke="#374151" strokeWidth={8}
          />
          <circle
            cx={size / 2} cy={size / 2} r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={8}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            style={{ transition: 'stroke-dashoffset 0.7s ease, stroke 0.5s ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-white font-bold font-mono text-sm">
            {(pct * 100).toFixed(0)}%
          </span>
        </div>
      </div>
      <span className="text-gray-400 text-xs text-center">{label}</span>
    </div>
  );
}

function MetricRow({ icon, label, value, unit, danger = false }) {
  return (
    <div className={`flex items-center justify-between p-2 rounded-lg ${
      danger ? 'bg-red-900/20 border border-red-700/30' : 'bg-black/20'
    }`}>
      <div className="flex items-center gap-2 text-purple-300/70 text-xs">
        {icon}
        <span>{label}</span>
      </div>
      <span className={`font-mono font-bold text-sm ${danger ? 'text-red-300' : 'text-white'}`}>
        {value} <span className="text-purple-400/50 text-xs font-normal">{unit}</span>
      </span>
    </div>
  );
}

export default function PredictionPanel({ predictions }) {
  if (!predictions) return null;

  const {
    curtailment_prob = 0,
    excess_mw = 0,
    deficit_prob = 0,
    drop_mw = 0,
    confidence = 0,
  } = predictions;

  const highRisk = curtailment_prob > 0.7 || deficit_prob > 0.7;

  return (
    <div className={`bg-gradient-to-b from-purple-900/40 to-purple-950/60 border rounded-xl p-4 flex flex-col gap-3 ${
      highRisk ? 'border-red-500/50' : 'border-purple-700/40'
    }`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg ${highRisk ? 'bg-red-400/20 animate-pulse' : 'bg-purple-400/20'}`}>
            {highRisk
              ? <ShieldAlert size={18} className="text-red-400" />
              : <AlertTriangle size={18} className="text-purple-300" />
            }
          </div>
          <div>
            <h2 className="text-white font-bold text-sm">LSTM Predictions</h2>
            <p className="text-purple-400/60 text-xs">30-minute horizon</p>
          </div>
        </div>
        <div className={`text-xs px-2 py-0.5 rounded-full font-mono ${
          highRisk ? 'bg-red-400/20 text-red-300' : 'bg-purple-400/20 text-purple-300'
        }`}>
          {(confidence * 100).toFixed(0)}% confidence
        </div>
      </div>

      {/* Gauges */}
      <div className="flex justify-around py-2">
        <CircularGauge
          value={curtailment_prob}
          label="Curtailment Risk"
          size={84}
        />
        <CircularGauge
          value={deficit_prob}
          label="Deficit Risk"
          size={84}
        />
      </div>

      {/* Metric rows */}
      <div className="space-y-1.5">
        <MetricRow
          icon={<TrendingUp size={13} />}
          label="Predicted excess"
          value={excess_mw.toFixed(0)}
          unit="MW"
          danger={excess_mw > 200}
        />
        <MetricRow
          icon={<TrendingDown size={13} />}
          label="Predicted drop"
          value={drop_mw.toFixed(0)}
          unit="MW"
          danger={drop_mw > 100}
        />
        <MetricRow
          icon={<Target size={13} />}
          label="Model confidence"
          value={(confidence * 100).toFixed(0)}
          unit="%"
        />
      </div>

      {/* Alert banner */}
      {highRisk && (
        <div className="bg-red-900/40 border border-red-600/50 rounded-lg p-2 text-center">
          <p className="text-red-300 text-xs font-semibold animate-pulse">
            ⚠ HIGH RISK — Action recommended in next 30 min
          </p>
        </div>
      )}

      {!highRisk && curtailment_prob < 0.3 && deficit_prob < 0.3 && (
        <div className="bg-green-900/30 border border-green-700/30 rounded-lg p-2 text-center">
          <p className="text-green-400 text-xs font-medium">
            ✓ Grid conditions normal — Low curtailment risk
          </p>
        </div>
      )}
    </div>
  );
}
