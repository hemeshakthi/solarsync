import { useState } from 'react';
import { ShoppingCart, Plus, CheckCircle, Bell, X, MapPin, Zap } from 'lucide-react';
import { useSimulation }      from '../context/SimulationContext';
import { useSimulationStore } from '../store/simulationStore';
import { useAuditStore }      from '../store/auditStore';
import PublishOfferModal from '../components/modals/PublishOfferModal';
import { format } from 'date-fns';
import toast from 'react-hot-toast';

// ── Constants ─────────────────────────────────────────────────────────────────

const GRID_PRICE_PER_MWH = 8000; // ₹8/kWh = ₹8,000/MWh (TANGEDCO retail rate)

const SEED_OFFERS = [
  {
    id: 1001,
    seller: 'TANGEDCO Grid',
    site: 'Madurai Substation',
    distanceKm: 42,
    type: 'sell',
    price_per_mwh: 3200,
    quantity_mw: 100,
    duration_h: 4,
    status: 'active',
    postedAt: '2026-02-26T06:00:00Z',
    tangedco_approved: true,
    timeWindow: '08:00 – 12:00',
  },
  {
    id: 1002,
    seller: 'Wind Farm A',
    site: 'Kayathar Wind Park',
    distanceKm: 28,
    type: 'sell',
    price_per_mwh: 2800,
    quantity_mw: 50,
    duration_h: 2,
    status: 'active',
    postedAt: '2026-02-26T07:30:00Z',
    tangedco_approved: false,
    timeWindow: '09:00 – 11:00',
  },
  {
    id: 1003,
    seller: 'Factory Corp',
    site: 'Tuticorin Industrial',
    distanceKm: 15,
    type: 'buy',
    price_per_mwh: 3500,
    quantity_mw: 75,
    duration_h: 6,
    status: 'active',
    postedAt: '2026-02-26T08:00:00Z',
    tangedco_approved: true,
    timeWindow: '10:00 – 16:00',
  },
  {
    id: 1004,
    seller: 'TNEB Grid',
    site: 'Chennai Grid Hub',
    distanceKm: 610,
    type: 'sell',
    price_per_mwh: 2600,
    quantity_mw: 200,
    duration_h: 8,
    status: 'closed',
    postedAt: '2026-02-26T05:00:00Z',
    tangedco_approved: true,
    timeWindow: '06:00 – 14:00',
  },
];

// ── Offer Card ────────────────────────────────────────────────────────────────

function OfferCard({ offer, isOwn, accepted, onAccept, onNotifyLater, onClose }) {
  const isSell      = offer.type === 'sell';
  const isClosed    = offer.status === 'closed';
  const totalMwh    = offer.quantity_mw * offer.duration_h;
  const yourCost    = offer.price_per_mwh * totalMwh;
  const gridCost    = GRID_PRICE_PER_MWH * totalMwh;
  const savings     = gridCost - yourCost;
  const savingsPct  = ((savings / gridCost) * 100).toFixed(0);
  const savingsPos  = savings > 0;

  return (
    <div className={`border rounded-xl p-4 flex flex-col gap-3 transition-all ${
      isClosed    ? 'opacity-50 border-gray-700/30 bg-gray-800/20'
      : accepted  ? 'border-green-600/50 bg-green-900/10'
      : isSell    ? 'border-green-700/40 bg-green-900/10'
                  : 'border-blue-700/40 bg-blue-900/10'
    }`}>

      {/* Row 1: type badge + site + badges + close */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
            isSell ? 'bg-green-400/20 text-green-300' : 'bg-blue-400/20 text-blue-300'
          }`}>
            {isSell ? 'SELL' : 'BUY'}
          </span>

          <div>
            <div className="text-white text-sm font-semibold leading-tight">{offer.seller}</div>
            <div className="flex items-center gap-1 text-gray-500 text-xs">
              <MapPin size={10} />
              {offer.site} · {offer.distanceKm} km
            </div>
          </div>

          {offer.tangedco_approved && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-500/30 font-medium">
              ✓ TANGEDCO Pre-Approved
            </span>
          )}
          {isOwn && (
            <span className="text-xs text-yellow-400 bg-yellow-400/10 px-1.5 py-0.5 rounded">Your offer</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className={`text-xs px-2 py-0.5 rounded-full ${
            accepted     ? 'bg-green-400/20 text-green-300'
            : isClosed   ? 'bg-gray-700 text-gray-500'
                         : 'bg-green-400/15 text-green-400'
          }`}>
            {accepted ? 'accepted' : offer.status}
          </span>
          {isOwn && offer.status === 'active' && !accepted && (
            <button onClick={() => onClose(offer.id)} className="text-gray-500 hover:text-red-400 transition-colors">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: price / quantity / time window */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-black/20 rounded-lg p-2 text-center">
          <div className="text-gray-500 text-xs">Price</div>
          <div className="text-white font-mono font-bold text-sm">₹{offer.price_per_mwh.toLocaleString()}</div>
          <div className="text-gray-600 text-xs">/MWh</div>
        </div>
        <div className="bg-black/20 rounded-lg p-2 text-center">
          <div className="text-gray-500 text-xs">Quantity</div>
          <div className="text-white font-mono font-bold text-sm">{offer.quantity_mw} MW</div>
          <div className="text-gray-600 text-xs">× {offer.duration_h}h = {totalMwh} MWh</div>
        </div>
        <div className="bg-black/20 rounded-lg p-2 text-center">
          <div className="text-gray-500 text-xs">Time Window</div>
          <div className="text-white font-mono font-bold text-sm">{offer.timeWindow ?? `${offer.duration_h}h`}</div>
          <div className="text-gray-600 text-xs">today</div>
        </div>
      </div>

      {/* Row 3: cost comparison */}
      {!isClosed && !isOwn && (
        <div className="bg-black/30 rounded-xl p-3">
          <div className="text-gray-500 text-xs font-medium uppercase tracking-wider mb-2">Cost Comparison</div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-gray-500 text-xs">Your Cost</div>
              <div className="text-white font-mono font-bold text-sm">
                ₹{(yourCost / 1000).toFixed(0)}K
              </div>
            </div>
            <div>
              <div className="text-gray-500 text-xs">Grid Cost</div>
              <div className="text-gray-400 font-mono font-bold text-sm line-through">
                ₹{(gridCost / 1000).toFixed(0)}K
              </div>
            </div>
            <div>
              <div className="text-gray-500 text-xs">Savings</div>
              <div className={`font-mono font-bold text-sm ${savingsPos ? 'text-green-300' : 'text-red-300'}`}>
                {savingsPos ? '+' : ''}₹{(Math.abs(savings) / 1000).toFixed(0)}K
              </div>
              <div className={`text-xs font-medium ${savingsPos ? 'text-green-400' : 'text-red-400'}`}>
                {savingsPos ? '▼' : '▲'}{Math.abs(savingsPct)}%
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Row 4: posted time */}
      <div className="text-gray-600 text-xs">
        Posted: {format(new Date(offer.postedAt), 'dd MMM yyyy, HH:mm')}
      </div>

      {/* Row 5: action buttons */}
      {!isClosed && !isOwn && (
        <div className="flex items-center gap-2 pt-1 border-t border-white/5">
          {accepted ? (
            <div className="flex items-center gap-2 text-green-300 text-xs font-medium">
              <CheckCircle size={14} />
              Offer accepted — awaiting confirmation
            </div>
          ) : (
            <>
              <button
                onClick={() => onAccept(offer)}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-green-500/20 text-green-300 border border-green-500/30 rounded-lg hover:bg-green-500/30 font-medium transition-all"
              >
                <Zap size={12} /> Accept Offer
              </button>
              <button
                onClick={() => onNotifyLater(offer)}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-gray-700/40 text-gray-400 border border-gray-600/30 rounded-lg hover:bg-gray-600/40 transition-all"
              >
                <Bell size={12} /> Notify Later
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Marketplace() {
  const { solarFarm }                                     = useSimulation();
  const { marketplaceOffers, publishOffer, closeOffer }   = useSimulationStore();
  const addLog                                            = useAuditStore((s) => s.addLog);

  const [modalOpen, setModalOpen]   = useState(false);
  const [accepted,  setAccepted]    = useState({}); // { offerId: true }

  const allOffers  = [...SEED_OFFERS, ...marketplaceOffers];
  const active     = allOffers.filter((o) => o.status === 'active');
  const closed     = allOffers.filter((o) => o.status === 'closed');
  const totalValue = active.reduce((s, o) => s + (o.price_per_mwh * o.quantity_mw * o.duration_h) / 1000, 0);

  const currentOutput = solarFarm?.current_output_mw ?? 0;

  const handlePublish = (offer) => {
    publishOffer(offer);
    addLog('Marketplace Offer Published', {
      type: offer.type, quantity: `${offer.quantity_mw} MW`, price: `₹${offer.price_per_mwh}/MWh`,
    });
    toast.success('Offer published to marketplace');
    setModalOpen(false);
  };

  const handleClose = (id) => {
    closeOffer(id);
    addLog('Marketplace Offer Closed', { offerId: id });
    toast.success('Offer closed');
  };

  const handleAccept = (offer) => {
    setAccepted(prev => ({ ...prev, [offer.id]: true }));
    addLog('Marketplace Offer Accepted', {
      offerId: offer.id,
      seller: offer.seller,
      quantity: `${offer.quantity_mw} MW`,
      price: `₹${offer.price_per_mwh}/MWh`,
    });
    toast.success(`Offer accepted from ${offer.seller}`, { duration: 3000 });
  };

  const handleNotifyLater = (offer) => {
    toast(`Reminder set for ${offer.seller} offer`, { duration: 2000 });
  };

  return (
    <div className="p-4 max-w-5xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-white font-bold text-lg flex items-center gap-2">
            <ShoppingCart size={20} className="text-purple-400" /> Energy Marketplace
          </h1>
          <p className="text-gray-500 text-xs mt-0.5">
            Buy and sell surplus solar energy — compare against TANGEDCO grid rates
          </p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-yellow-400/10 text-yellow-300 border border-yellow-500/30 rounded-lg hover:bg-yellow-400/20 transition-all"
        >
          <Plus size={13} /> Publish Offer
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3 mb-5">
        <div className="bg-purple-900/20 border border-purple-700/30 rounded-xl p-3 text-center">
          <div className="text-purple-300 font-mono font-bold text-xl">{active.length}</div>
          <div className="text-purple-500 text-xs mt-0.5">Active Offers</div>
        </div>
        <div className="bg-yellow-900/20 border border-yellow-700/30 rounded-xl p-3 text-center">
          <div className="text-yellow-300 font-mono font-bold text-xl">₹{totalValue.toFixed(0)}K</div>
          <div className="text-yellow-500 text-xs mt-0.5">Open Value</div>
        </div>
        <div className="bg-green-900/20 border border-green-700/30 rounded-xl p-3 text-center">
          <div className="text-green-300 font-mono font-bold text-xl">{currentOutput.toFixed(0)} MW</div>
          <div className="text-green-500 text-xs mt-0.5">Current Output</div>
        </div>
        <div className="bg-gray-800/40 border border-gray-700/30 rounded-xl p-3 text-center">
          <div className="text-gray-300 font-mono font-bold text-xl">₹8,000</div>
          <div className="text-gray-500 text-xs mt-0.5">Grid Price /MWh</div>
        </div>
      </div>

      {/* Grid rate reference */}
      <div className="mb-4 text-xs text-gray-600 flex items-center gap-2">
        <span className="w-3 h-3 rounded-full bg-red-400/60 inline-block" />
        Savings calculated vs TANGEDCO retail rate of ₹8,000/MWh (₹8/kWh)
      </div>

      {/* Active offers */}
      <h2 className="text-gray-400 text-xs font-semibold uppercase tracking-wider mb-3">Active Offers</h2>
      <div className="space-y-3 mb-6">
        {active.length > 0
          ? active.map((o) => (
            <OfferCard
              key={o.id}
              offer={o}
              isOwn={marketplaceOffers.some((mo) => mo.id === o.id)}
              accepted={!!accepted[o.id]}
              onAccept={handleAccept}
              onNotifyLater={handleNotifyLater}
              onClose={handleClose}
            />
          ))
          : <p className="text-gray-600 text-sm py-4 text-center">No active offers</p>
        }
      </div>

      {/* Closed offers */}
      {closed.length > 0 && (
        <>
          <h2 className="text-gray-400 text-xs font-semibold uppercase tracking-wider mb-3">Closed Offers</h2>
          <div className="space-y-3">
            {closed.map((o) => (
              <OfferCard
                key={o.id}
                offer={o}
                isOwn={marketplaceOffers.some((mo) => mo.id === o.id)}
                accepted={!!accepted[o.id]}
                onAccept={handleAccept}
                onNotifyLater={handleNotifyLater}
                onClose={handleClose}
              />
            ))}
          </div>
        </>
      )}

      <PublishOfferModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onPublish={handlePublish}
        currentOutput={currentOutput}
      />
    </div>
  );
}
