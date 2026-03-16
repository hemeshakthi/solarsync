import { Zap, X, Sliders, Battery, MessageSquare, ShoppingCart } from 'lucide-react';
import { useState } from 'react';

function ActionBtn({ icon, label, sub, ring, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center justify-center gap-1 p-3 rounded-xl border text-xs font-medium transition-all hover:scale-105 active:scale-95 ${ring}`}
    >
      <span className="mb-0.5">{icon}</span>
      <span className="leading-tight">{label}</span>
      {sub && <span className="opacity-60 text-xs leading-none">{sub}</span>}
    </button>
  );
}

export default function ActionCenter({
  curtailmentProb  = 0,
  congestionPct    = 0,
  panelAngle       = 0,
  optimalAngle     = 0,
  factories        = [],
  onTiltPanels,
  onChargeBattery,
  onNotifyFactories,
  onPublishOffer,
}) {
  const [dismissed, setDismissed] = useState(false);
  const isActive = curtailmentProb > 0.5 || congestionPct > 80;

  if (!isActive || dismissed) return null;

  const riskPct  = Math.round(Math.max(curtailmentProb * 100, congestionPct));
  const isCrit   = riskPct >= 80;
  const primary  = curtailmentProb > 0.5
    ? `High curtailment risk detected — ${Math.round(curtailmentProb * 100)}% probability`
    : `Grid congestion critical — ${congestionPct.toFixed(0)}% capacity`;

  const recommended = Math.max(0, Math.round(optimalAngle - 2));

  return (
    <div className={`mx-3 mb-3 rounded-xl border p-4 ${
      isCrit
        ? 'bg-gradient-to-r from-red-950/60 to-orange-950/60 border-red-600/50'
        : 'bg-gradient-to-r from-orange-950/50 to-yellow-950/40 border-orange-600/50'
    }`}>
      {/* Header row */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg ${isCrit ? 'bg-red-400/20 animate-pulse' : 'bg-orange-400/20 animate-pulse'}`}>
            <Zap size={16} className={isCrit ? 'text-red-400' : 'text-orange-400'} />
          </div>
          <div>
            <h3 className={`font-bold text-sm ${isCrit ? 'text-red-300' : 'text-orange-300'}`}>
              AI Action Center
            </h3>
            <p className="text-gray-400 text-xs mt-0.5">{primary}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-xs px-2 py-0.5 rounded-full font-bold border ${
            isCrit
              ? 'bg-red-500/20 text-red-400 border-red-500/40'
              : 'bg-orange-500/20 text-orange-400 border-orange-500/40'
          }`}>
            {isCrit ? 'CRITICAL' : 'HIGH RISK'}
          </span>
          <button
            onClick={() => setDismissed(true)}
            className="text-gray-600 hover:text-gray-400 transition-colors"
            title="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <p className="text-gray-500 text-xs mb-3">
        Recommended actions — click any to execute:
      </p>

      {/* Action buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <ActionBtn
          icon={<Sliders size={16} />}
          label="Tilt Panels"
          sub={`→ ${recommended}°`}
          ring="border-yellow-600/50 bg-yellow-400/10 text-yellow-300 hover:bg-yellow-400/20"
          onClick={onTiltPanels}
        />
        <ActionBtn
          icon={<Battery size={16} />}
          label="Charge Battery"
          sub="25 MW setpoint"
          ring="border-green-600/50 bg-green-400/10 text-green-300 hover:bg-green-400/20"
          onClick={onChargeBattery}
        />
        <ActionBtn
          icon={<MessageSquare size={16} />}
          label="Notify Factories"
          sub={`${factories.length} sites`}
          ring="border-purple-600/50 bg-purple-400/10 text-purple-300 hover:bg-purple-400/20"
          onClick={onNotifyFactories}
        />
        <ActionBtn
          icon={<ShoppingCart size={16} />}
          label="Publish Offer"
          sub="to marketplace"
          ring="border-blue-600/50 bg-blue-400/10 text-blue-300 hover:bg-blue-400/20"
          onClick={onPublishOffer}
        />
      </div>
    </div>
  );
}
