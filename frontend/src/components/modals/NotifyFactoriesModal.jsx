import { useState, useEffect } from 'react';
import { X, Bell, MessageSquare, CheckCircle } from 'lucide-react';

const DEFAULT_FACTORIES = ['Textile Factory', 'Dairy Factory', 'Cold Storage'];

const TEMPLATES = [
  { label: 'Absorb surplus', text: 'Excess solar available now — increase flexible load to absorb surplus energy and reduce curtailment.' },
  { label: 'Congestion alert', text: 'Grid congestion detected — prepare to reduce non-essential loads in the next 30 minutes.' },
  { label: 'Curtailment risk', text: 'Curtailment risk in 30 min (75%) — shift loads now to consume solar and avoid waste.' },
  { label: 'Battery low', text: 'Farm battery SoC low — avoid high-power operations for the next hour if possible.' },
];

function WA_STEPS(factories) {
  return factories.map((f, i) => ({
    at: Math.round((i / factories.length) * 90),
    text: `Sending WhatsApp to ${f}…`,
  })).concat([{ at: 100, text: '✓ All factories notified' }]);
}

export default function NotifyFactoriesModal({ open, factory, onClose, onSend }) {
  // When opened from Overview / Action Center, all factories are available
  // When opened from a specific factory card, just that factory is pre-selected
  const allFactories  = factory ? [factory, ...DEFAULT_FACTORIES.filter((f) => f !== factory)] : DEFAULT_FACTORIES;
  const [checked,     setChecked]  = useState({});
  const [message,     setMessage]  = useState('');
  const [mwOffer,     setMwOffer]  = useState(30);
  const [price,       setPrice]    = useState(3.2);
  const [status,      setStatus]   = useState('idle');
  const [progress,    setProgress] = useState(0);
  const [stepText,    setStepText] = useState('');

  useEffect(() => {
    if (open) {
      // Default: all checked
      setChecked(Object.fromEntries(allFactories.map((f) => [f, true])));
      setStatus('idle');
      setProgress(0);
      setMessage('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = allFactories.filter((f) => checked[f]);
  const steps    = WA_STEPS(selected);

  const currentStepText = (pct) =>
    [...steps].reverse().find((s) => pct >= s.at)?.text ?? steps[0]?.text ?? '';

  useEffect(() => {
    if (status !== 'sending') return;
    const start    = Date.now();
    const duration = 2000 + selected.length * 400;
    const id = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct     = Math.min(100, (elapsed / duration) * 100);
      setProgress(pct);
      setStepText(currentStepText(pct));
      if (elapsed >= duration) { clearInterval(id); setStatus('done'); }
    }, 40);
    return () => clearInterval(id);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== 'done') return;
    const id = setTimeout(() => {
      selected.forEach((f) => onSend(f, message || TEMPLATES[0].text));
      setStatus('idle');
      setProgress(0);
    }, 700);
    return () => clearTimeout(id);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-gray-700/60 rounded-2xl p-6 w-full max-w-md shadow-2xl">

        <div className="flex items-center justify-between mb-5">
          <h2 className="text-white font-semibold text-base flex items-center gap-2">
            <MessageSquare size={16} className="text-green-400" /> Notify Factories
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
              <div className="text-white font-medium">
                {status === 'done' ? 'Notifications sent!' : 'Sending via WhatsApp…'}
              </div>
              <div className="text-gray-500 text-xs mt-0.5">{selected.length} factories</div>
            </div>

            <div>
              <div className="flex justify-between text-xs text-gray-400 mb-1.5">
                <span>{stepText}</span>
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
              <div className="space-y-1">
                {selected.map((f) => (
                  <div key={f} className="flex items-center gap-2 text-green-400 text-xs">
                    <CheckCircle size={12} /> {f} — notified
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Idle state */
          <div className="space-y-4">
            {/* Factory checkboxes */}
            <div>
              <p className="text-gray-500 text-xs uppercase tracking-wider mb-2">Recipients</p>
              <div className="space-y-1.5">
                {allFactories.map((f) => (
                  <label key={f} className={`flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-all ${
                    checked[f]
                      ? 'bg-purple-400/10 border-purple-500/30'
                      : 'bg-gray-800/40 border-gray-700/40 hover:border-gray-600'
                  }`}>
                    <input
                      type="checkbox"
                      checked={!!checked[f]}
                      onChange={(e) => setChecked((v) => ({ ...v, [f]: e.target.checked }))}
                      className="accent-purple-400"
                    />
                    <div className="flex items-center gap-2 text-sm">
                      <Bell size={13} className={checked[f] ? 'text-purple-400' : 'text-gray-500'} />
                      <span className={checked[f] ? 'text-purple-300' : 'text-gray-400'}>{f}</span>
                    </div>
                    {checked[f] && (
                      <span className="ml-auto text-xs text-purple-400/60 font-mono">
                        {mwOffer} MW · ₹{price}/kWh
                      </span>
                    )}
                  </label>
                ))}
              </div>
            </div>

            {/* Offer params */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-gray-500 text-xs uppercase tracking-wider block mb-1">MW Offer each</label>
                <input
                  type="number" min={5} max={200} step={5}
                  value={mwOffer}
                  onChange={(e) => setMwOffer(Number(e.target.value))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:border-purple-500/60 transition-all"
                />
              </div>
              <div>
                <label className="text-gray-500 text-xs uppercase tracking-wider block mb-1">Price ₹/kWh</label>
                <input
                  type="number" min={1} max={10} step={0.1}
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:border-purple-500/60 transition-all"
                />
              </div>
            </div>

            {/* Quick templates */}
            <div>
              <p className="text-gray-500 text-xs uppercase tracking-wider mb-2">Quick message</p>
              <div className="grid grid-cols-2 gap-1.5">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.label}
                    onClick={() => setMessage(t.text)}
                    className={`text-xs p-2 rounded-lg border text-left transition-all ${
                      message === t.text
                        ? 'bg-purple-400/10 border-purple-500/30 text-purple-300'
                        : 'bg-gray-800/40 border-gray-700/40 text-gray-500 hover:text-gray-300 hover:border-gray-600'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom message */}
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Or type a custom message…"
              rows={2}
              className="w-full bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:border-purple-500/60 resize-none transition-all"
            />

            <div className="flex gap-2">
              <button onClick={onClose}
                className="flex-1 py-2 text-sm text-gray-400 border border-gray-700/40 rounded-lg hover:bg-gray-800/50 transition-all">
                Cancel
              </button>
              <button
                onClick={() => { if (selected.length > 0) setStatus('sending'); }}
                disabled={selected.length === 0}
                className="flex-1 py-2 text-sm font-medium bg-green-600 hover:bg-green-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg transition-all flex items-center justify-center gap-1.5"
              >
                <MessageSquare size={13} />
                Send WhatsApp ({selected.length})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
