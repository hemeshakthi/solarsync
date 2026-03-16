import { useState } from 'react';
import { X, ShoppingCart } from 'lucide-react';

export default function PublishOfferModal({ open, onClose, onPublish, currentOutput }) {
  const [type,     setType]     = useState('sell');
  const [price,    setPrice]    = useState(3000);
  const [quantity, setQuantity] = useState(50);
  const [duration, setDuration] = useState(2);

  if (!open) return null;

  const estValue = ((price * quantity * duration) / 1000).toFixed(0);

  const handlePublish = () => {
    onPublish({
      seller:          'SolarSync Farm',
      type,
      price_per_mwh:   price,
      quantity_mw:     quantity,
      duration_h:      duration,
    });
    // reset
    setType('sell'); setPrice(3000); setQuantity(50); setDuration(2);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-gray-700/60 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-white font-semibold text-base flex items-center gap-2">
            <ShoppingCart size={16} className="text-yellow-400" /> Publish Offer
          </h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4">
          {/* Type */}
          <div>
            <label className="text-gray-400 text-xs uppercase tracking-wider block mb-1.5">Offer Type</label>
            <div className="grid grid-cols-2 gap-2">
              {['sell', 'buy'].map((t) => (
                <button key={t} onClick={() => setType(t)}
                  className={`py-2 rounded-lg border text-sm font-medium transition-all ${
                    type === t
                      ? t === 'sell'
                        ? 'bg-green-400/20 text-green-300 border-green-500/40'
                        : 'bg-blue-400/20 text-blue-300 border-blue-500/40'
                      : 'bg-gray-800/40 text-gray-400 border-gray-700/40 hover:border-gray-600'
                  }`}>
                  {t === 'sell' ? 'Sell' : 'Buy'}
                </button>
              ))}
            </div>
          </div>

          {/* Price */}
          <div>
            <label className="text-gray-400 text-xs uppercase tracking-wider block mb-1.5">
              Price (₹/MWh) — <span className="text-white font-mono">₹{price.toLocaleString()}</span>
            </label>
            <input type="range" min={1500} max={6000} step={50} value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              className="w-full accent-yellow-400" />
            <div className="flex justify-between text-gray-600 text-xs mt-0.5">
              <span>₹1,500</span><span>₹6,000</span>
            </div>
          </div>

          {/* Quantity */}
          <div>
            <label className="text-gray-400 text-xs uppercase tracking-wider block mb-1.5">
              Quantity — <span className="text-white font-mono">{quantity} MW</span>
              {type === 'sell' && currentOutput > 0 && (
                <span className="text-gray-500 ml-1">(current: {currentOutput.toFixed(0)} MW)</span>
              )}
            </label>
            <input type="range" min={10} max={500} step={10} value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className="w-full accent-yellow-400" />
          </div>

          {/* Duration */}
          <div>
            <label className="text-gray-400 text-xs uppercase tracking-wider block mb-1.5">
              Duration — <span className="text-white font-mono">{duration} hour{duration > 1 ? 's' : ''}</span>
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 4, 8].map((h) => (
                <button key={h} onClick={() => setDuration(h)}
                  className={`py-1.5 text-xs rounded-lg border transition-all ${
                    duration === h
                      ? 'bg-yellow-400/20 text-yellow-300 border-yellow-500/40'
                      : 'bg-gray-800/40 text-gray-400 border-gray-700/40 hover:border-gray-600'
                  }`}>
                  {h}h
                </button>
              ))}
            </div>
          </div>

          {/* Estimate */}
          <div className="bg-gray-800/50 rounded-xl p-3 flex justify-between items-center">
            <span className="text-gray-400 text-sm">Estimated value</span>
            <span className={`font-mono font-bold text-lg ${type === 'sell' ? 'text-green-300' : 'text-blue-300'}`}>
              ₹{estValue}K
            </span>
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={onClose}
            className="flex-1 py-2 text-sm text-gray-400 border border-gray-700/40 rounded-lg hover:bg-gray-800/50 transition-all">
            Cancel
          </button>
          <button onClick={handlePublish}
            className="flex-1 py-2 text-sm font-medium bg-yellow-500 hover:bg-yellow-400 text-gray-950 rounded-lg transition-all">
            Publish Offer
          </button>
        </div>
      </div>
    </div>
  );
}
