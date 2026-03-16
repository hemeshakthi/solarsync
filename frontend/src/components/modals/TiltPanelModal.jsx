import { useState, useEffect } from 'react';
import { X, Sliders, CheckCircle } from 'lucide-react';

const STEPS = [
  { at: 0,    text: 'Sending signal to NEXTracker…' },
  { at: 33,   text: 'Adjusting azimuth tracking motors…' },
  { at: 66,   text: 'Verifying panel position…' },
  { at: 100,  text: '✓ Position confirmed' },
];

function stepText(pct) {
  return [...STEPS].reverse().find((s) => pct >= s.at)?.text ?? STEPS[0].text;
}

export default function TiltPanelModal({ open, onClose, currentAngle, optimalAngle, onSave }) {
  const [angle,    setAngle]    = useState(Math.round(currentAngle ?? 0));
  const [status,   setStatus]   = useState('idle');   // idle | sending | done
  const [progress, setProgress] = useState(0);

  // Reset when opened
  useEffect(() => {
    if (open) { setAngle(Math.round(currentAngle ?? 0)); setStatus('idle'); setProgress(0); }
  }, [open, currentAngle]);

  // Animate progress when sending
  useEffect(() => {
    if (status !== 'sending') return;
    const start    = Date.now();
    const duration = 3000;
    const id = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct     = Math.min(100, (elapsed / duration) * 100);
      setProgress(pct);
      if (elapsed >= duration) { clearInterval(id); setStatus('done'); }
    }, 40);
    return () => clearInterval(id);
  }, [status]);

  // Call onSave after done
  useEffect(() => {
    if (status !== 'done') return;
    const id = setTimeout(() => { onSave(angle); setStatus('idle'); setProgress(0); }, 600);
    return () => clearTimeout(id);
  }, [status, angle, onSave]);

  if (!open) return null;

  const recommended = Math.max(0, Math.round((optimalAngle ?? currentAngle ?? 0) - 2));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-gray-700/60 rounded-2xl p-6 w-full max-w-sm shadow-2xl">

        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-white font-semibold text-base flex items-center gap-2">
            <Sliders size={16} className="text-yellow-400" /> Adjust Panel Tilt
          </h2>
          {status === 'idle' && (
            <button onClick={onClose} className="text-gray-500 hover:text-gray-300 transition-colors">
              <X size={18} />
            </button>
          )}
        </div>

        {/* Sending state */}
        {status !== 'idle' ? (
          <div className="space-y-4">
            <div className="text-center py-2">
              {status === 'done'
                ? <CheckCircle size={40} className="text-green-400 mx-auto mb-2" />
                : (
                  <div className="w-10 h-10 border-2 border-yellow-400/30 border-t-yellow-400 rounded-full animate-spin mx-auto mb-2" />
                )
              }
              <div className="text-yellow-300 font-mono font-bold text-2xl">{angle}°</div>
              <div className="text-gray-500 text-xs mt-1">target angle</div>
            </div>

            <div>
              <div className="flex justify-between text-xs text-gray-400 mb-1.5">
                <span>{stepText(progress)}</span>
                <span className="font-mono">{Math.round(progress)}%</span>
              </div>
              <div className="w-full bg-gray-700 rounded-full h-2">
                <div
                  className="bg-yellow-400 h-2 rounded-full transition-all duration-100"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {status === 'done' && (
              <p className="text-green-400 text-xs text-center font-medium">
                ✓ Panels tilted to {angle}°
              </p>
            )}
          </div>
        ) : (
          /* Idle state — angle picker */
          <div className="space-y-4">
            {/* Big angle display */}
            <div className="bg-gray-800/60 rounded-xl p-4 text-center">
              <div className="text-yellow-300 font-mono font-bold text-4xl">{angle}°</div>
              <div className="text-gray-500 text-xs mt-1">
                Current: {(currentAngle ?? 0).toFixed(1)}° · Optimal: {(optimalAngle ?? 0).toFixed(1)}°
              </div>
            </div>

            {/* Slider */}
            <div>
              <input
                type="range" min={0} max={90} step={1}
                value={angle}
                onChange={(e) => setAngle(Number(e.target.value))}
                className="w-full accent-yellow-400"
              />
              <div className="flex justify-between text-gray-600 text-xs mt-0.5">
                <span>0°</span><span>45°</span><span>90°</span>
              </div>
            </div>

            {/* Preset buttons */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '0°', val: 0 },
                { label: `Recommended (${recommended}°)`, val: recommended },
                { label: `Optimal (${Math.round(optimalAngle ?? 0)}°)`, val: Math.round(optimalAngle ?? 0) },
              ].map(({ label, val }) => (
                <button
                  key={val}
                  onClick={() => setAngle(val)}
                  className={`text-xs py-1.5 rounded-lg border transition-all ${
                    angle === val
                      ? 'bg-yellow-400/20 text-yellow-300 border-yellow-500/40'
                      : 'bg-gray-800/60 text-gray-400 border-gray-700/40 hover:border-gray-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex gap-2 pt-1">
              <button onClick={onClose}
                className="flex-1 py-2 text-sm text-gray-400 border border-gray-700/40 rounded-lg hover:bg-gray-800/50 transition-all">
                Cancel
              </button>
              <button
                onClick={() => setStatus('sending')}
                className="flex-1 py-2 text-sm font-medium bg-yellow-500 hover:bg-yellow-400 text-gray-950 rounded-lg transition-all"
              >
                Apply {angle}°
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
