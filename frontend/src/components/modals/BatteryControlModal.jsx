import { useState, useEffect } from 'react';
import { X, Battery, CheckCircle } from 'lucide-react';

const MODES = [
  { id: 'auto',      label: 'Auto',           desc: 'System manages based on grid conditions', color: 'text-green-300',  border: 'border-green-500/30',  bg: 'bg-green-400/10'  },
  { id: 'charge',    label: 'Force Charge',   desc: 'Absorb excess solar — charge now',        color: 'text-blue-300',   border: 'border-blue-500/30',   bg: 'bg-blue-400/10'   },
  { id: 'discharge', label: 'Force Discharge',desc: 'Supply grid during deficit',              color: 'text-orange-300', border: 'border-orange-500/30', bg: 'bg-orange-400/10' },
  { id: 'hold',      label: 'Hold SoC',       desc: 'Pause charge and discharge cycles',       color: 'text-gray-300',   border: 'border-gray-600/30',   bg: 'bg-gray-700/20'   },
];

const BMS_STEPS = [
  { at: 0,   text: 'Sending signal to Battery BMS…' },
  { at: 25,  text: 'Verifying SoC and cell health…' },
  { at: 50,  text: 'Switching inverter mode…' },
  { at: 80,  text: 'Confirming power setpoint…' },
  { at: 100, text: '✓ BMS mode updated' },
];

function stepText(pct) {
  return [...BMS_STEPS].reverse().find((s) => pct >= s.at)?.text ?? BMS_STEPS[0].text;
}

export default function BatteryControlModal({ open, onClose, currentMode, soc, onSave }) {
  const [selected,    setSelected]    = useState(currentMode ?? 'auto');
  const [targetPower, setTargetPower] = useState(25);
  const [status,      setStatus]      = useState('idle');
  const [progress,    setProgress]    = useState(0);

  useEffect(() => {
    if (open) { setSelected(currentMode ?? 'auto'); setStatus('idle'); setProgress(0); }
  }, [open, currentMode]);

  useEffect(() => {
    if (status !== 'sending') return;
    const start    = Date.now();
    const duration = 2500;
    const id = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct     = Math.min(100, (elapsed / duration) * 100);
      setProgress(pct);
      if (elapsed >= duration) { clearInterval(id); setStatus('done'); }
    }, 40);
    return () => clearInterval(id);
  }, [status]);

  useEffect(() => {
    if (status !== 'done') return;
    const id = setTimeout(() => { onSave(selected); setStatus('idle'); setProgress(0); }, 600);
    return () => clearTimeout(id);
  }, [status, selected, onSave]);

  if (!open) return null;

  const modeInfo = MODES.find((m) => m.id === selected) ?? MODES[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-gray-700/60 rounded-2xl p-6 w-full max-w-sm shadow-2xl">

        <div className="flex items-center justify-between mb-5">
          <h2 className="text-white font-semibold text-base flex items-center gap-2">
            <Battery size={16} className="text-green-400" /> Battery Control
          </h2>
          {status === 'idle' && (
            <button onClick={onClose} className="text-gray-500 hover:text-gray-300 transition-colors">
              <X size={18} />
            </button>
          )}
        </div>

        {status !== 'idle' ? (
          /* Sending state */
          <div className="space-y-4">
            <div className="text-center py-2">
              {status === 'done'
                ? <CheckCircle size={40} className="text-green-400 mx-auto mb-2" />
                : <div className="w-10 h-10 border-2 border-green-400/30 border-t-green-400 rounded-full animate-spin mx-auto mb-2" />
              }
              <div className={`font-semibold text-base ${modeInfo.color}`}>{modeInfo.label}</div>
              {selected !== 'auto' && selected !== 'hold' && (
                <div className="text-gray-500 text-xs mt-0.5">{targetPower} MW setpoint</div>
              )}
            </div>

            <div>
              <div className="flex justify-between text-xs text-gray-400 mb-1.5">
                <span>{stepText(progress)}</span>
                <span className="font-mono">{Math.round(progress)}%</span>
              </div>
              <div className="w-full bg-gray-700 rounded-full h-2">
                <div
                  className="bg-green-400 h-2 rounded-full transition-all duration-100"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {status === 'done' && (
              <p className="text-green-400 text-xs text-center font-medium">
                ✓ Battery mode set to {modeInfo.label}
              </p>
            )}
          </div>
        ) : (
          /* Idle state */
          <div className="space-y-4">
            {/* SoC display */}
            <div className="bg-gray-800/50 rounded-xl p-3 flex items-center justify-between">
              <span className="text-gray-400 text-sm">Current SoC</span>
              <span className={`font-mono font-bold text-lg ${
                (soc ?? 50) > 60 ? 'text-green-400' : (soc ?? 50) > 30 ? 'text-yellow-400' : 'text-red-400'
              }`}>{(soc ?? 50).toFixed(1)}%</span>
            </div>

            {/* Mode selection */}
            <div className="space-y-1.5">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSelected(m.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-all ${
                    selected === m.id
                      ? `${m.bg} ${m.border}`
                      : 'bg-gray-800/30 border-gray-700/40 hover:border-gray-600'
                  }`}
                >
                  <div className={`text-sm font-medium ${selected === m.id ? m.color : 'text-gray-300'}`}>
                    {m.label}
                  </div>
                  <div className="text-gray-500 text-xs mt-0.5">{m.desc}</div>
                </button>
              ))}
            </div>

            {/* Target power — only for charge/discharge */}
            {(selected === 'charge' || selected === 'discharge') && (
              <div>
                <div className="flex justify-between text-xs text-gray-400 mb-1.5">
                  <span>Target Power</span>
                  <span className="font-mono text-white font-bold">{targetPower} MW</span>
                </div>
                <input
                  type="range" min={5} max={50} step={5}
                  value={targetPower}
                  onChange={(e) => setTargetPower(Number(e.target.value))}
                  className="w-full accent-green-400"
                />
                <div className="flex justify-between text-gray-600 text-xs mt-0.5">
                  <span>5 MW</span><span>50 MW</span>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button onClick={onClose}
                className="flex-1 py-2 text-sm text-gray-400 border border-gray-700/40 rounded-lg hover:bg-gray-800/50 transition-all">
                Cancel
              </button>
              <button
                onClick={() => setStatus('sending')}
                className="flex-1 py-2 text-sm font-medium bg-green-600 hover:bg-green-500 text-white rounded-lg transition-all"
              >
                Apply — {modeInfo.label}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
