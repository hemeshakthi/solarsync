import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, ChevronDown, LogOut, Settings, MapPin,
  Wifi, WifiOff, Gauge, Activity, Zap, Sun, User,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useSimulation } from '../../context/SimulationContext';
import { formatSimTime, freqColor, pctColor } from '../../utils/helpers';
import toast from 'react-hot-toast';

const SITES = [
  'Ramanathapuram Solar Park',
  'Tirunelveli Solar Farm',
  'Tuticorin Wind-Solar Hybrid',
];

function getInitials(email = '') {
  const name = email.split('@')[0];
  const parts = name.split(/[._-]/);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('').slice(0, 2) || 'U';
}

function TopStat({ icon, label, value, unit, color = 'text-white' }) {
  return (
    <div className="hidden lg:flex bg-gray-800/50 border border-gray-700/40 rounded-lg px-2.5 py-1 items-center gap-1.5">
      <div className="text-gray-600">{icon}</div>
      <div>
        <div className="text-gray-600 text-xs leading-none">{label}</div>
        <div className={`font-mono font-bold text-xs leading-snug ${color}`}>
          {value}<span className="text-gray-600 font-normal text-xs"> {unit}</span>
        </div>
      </div>
    </div>
  );
}

export default function Topbar() {
  const { user, role, logout }    = useAuthStore();
  const { wsConnected, solarFarm, factories, grid, simHour, notifications } = useSimulation();
  const navigate = useNavigate();

  const [site,     setSite]     = useState(SITES[0]);
  const [siteOpen, setSiteOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);

  const siteRef = useRef(null);
  const userRef = useRef(null);

  // Derived
  const gridFreq         = grid?.frequency_hz ?? 50;
  const congPct          = grid?.congestion_level_pct ?? 0;
  const totalFactoryLoad = factories.reduce((s, f) => s + (f.current_load_mw ?? 0), 0);
  const unread           = notifications.filter((n) => n.severity === 'critical').length;
  const initials         = getInitials(user?.email);

  // Close dropdowns on outside click
  useEffect(() => {
    const handler = (e) => {
      if (siteRef.current && !siteRef.current.contains(e.target)) setSiteOpen(false);
      if (userRef.current && !userRef.current.contains(e.target)) setUserOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleLogout = () => {
    logout();
    toast.success('Logged out');
    navigate('/login');
  };

  return (
    <header className="h-12 shrink-0 bg-gray-900/95 backdrop-blur border-b border-gray-700/50 px-3 flex items-center justify-between gap-2 z-40">

      {/* ── LEFT: hamburger spacer + site selector ─────────────────────── */}
      <div className="flex items-center gap-2">
        {/* Spacer for mobile hamburger */}
        <div className="w-9 lg:hidden" />

        {/* Site selector */}
        <div ref={siteRef} className="relative">
          <button
            onClick={() => setSiteOpen((v) => !v)}
            className="flex items-center gap-1.5 text-xs text-gray-300 bg-gray-800/60 border border-gray-700/40 hover:border-gray-600 rounded-lg px-2.5 py-1.5 transition-all"
          >
            <MapPin size={11} className="text-yellow-400 shrink-0" />
            <span className="hidden sm:block font-medium max-w-44 truncate">{site}</span>
            <ChevronDown size={11} className={`text-gray-500 transition-transform shrink-0 ${siteOpen ? 'rotate-180' : ''}`} />
          </button>

          {siteOpen && (
            <div className="absolute top-full left-0 mt-1 w-64 bg-gray-900 border border-gray-700/60 rounded-xl shadow-2xl z-50 py-1 overflow-hidden">
              {SITES.map((s) => (
                <button
                  key={s}
                  onClick={() => { setSite(s); setSiteOpen(false); toast.success(`Switched to ${s}`); }}
                  className={`w-full text-left text-xs px-3 py-2.5 transition-all flex items-center gap-2 ${
                    site === s
                      ? 'text-yellow-300 bg-yellow-400/10'
                      : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/60'
                  }`}
                >
                  <MapPin size={11} className={site === s ? 'text-yellow-400' : 'text-gray-600'} />
                  {s}
                  {site === s && <span className="ml-auto text-yellow-500 text-xs">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* KPI strip — global stats always visible */}
        <div className="flex items-center gap-1.5 ml-1">
          <TopStat icon={<Gauge size={11} />}    label="Sim Time"   value={formatSimTime(simHour)} unit="" color="text-yellow-300" />
          <TopStat icon={<Activity size={11} />} label="Freq"       value={gridFreq.toFixed(3)}    unit="Hz" color={freqColor(gridFreq)} />
          <TopStat icon={<Sun size={11} />}      label="Solar"      value={(solarFarm?.current_output_mw ?? 0).toFixed(0)} unit="MW" color="text-yellow-300" />
          <TopStat icon={<Activity size={11} />} label="Congestion" value={`${congPct.toFixed(1)}%`} unit="" color={pctColor(congPct)} />
          <TopStat icon={<Zap size={11} />}      label="Factories"  value={totalFactoryLoad.toFixed(0)} unit="MW" color="text-blue-300" />
        </div>
      </div>

      {/* ── RIGHT: ws status + bell + user dropdown ────────────────────── */}
      <div className="flex items-center gap-2 shrink-0">

        {/* WebSocket badge */}
        <div className={`hidden sm:flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium ${
          wsConnected
            ? 'bg-green-900/50 text-green-400 border border-green-700/40'
            : 'bg-red-900/50 text-red-400 border border-red-700/40 animate-pulse'
        }`}>
          {wsConnected ? <Wifi size={10} /> : <WifiOff size={10} />}
          <span>{wsConnected ? 'LIVE' : 'OFFLINE'}</span>
        </div>

        {/* Notifications bell */}
        <button
          onClick={() => navigate('/alerts')}
          className="relative p-2 text-gray-500 hover:text-gray-300 transition-colors"
          title="View alerts"
        >
          <Bell size={16} />
          {unread > 0 && (
            <span className="absolute top-0.5 right-0.5 min-w-4 h-4 flex items-center justify-center bg-red-500 text-white text-xs rounded-full font-bold px-0.5 leading-none">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>

        {/* User dropdown */}
        <div ref={userRef} className="relative">
          <button
            onClick={() => setUserOpen((v) => !v)}
            className="flex items-center gap-2 bg-gray-800/60 border border-gray-700/40 hover:border-gray-600 rounded-lg px-2 py-1.5 transition-all"
          >
            {/* Avatar circle with initials */}
            <div className="w-6 h-6 rounded-full bg-yellow-400/20 border border-yellow-500/30 flex items-center justify-center text-yellow-300 font-bold text-xs shrink-0">
              {initials}
            </div>
            <div className="hidden sm:block text-left leading-none">
              <div className="text-xs text-gray-300 max-w-24 truncate leading-snug">
                {user?.email?.split('@')[0] ?? 'user'}
              </div>
              <div className={`text-xs leading-snug ${role === 'Solar Operator' ? 'text-yellow-500/70' : 'text-blue-500/70'}`}>
                {role ?? 'Guest'}
              </div>
            </div>
            <ChevronDown size={11} className={`text-gray-500 transition-transform ${userOpen ? 'rotate-180' : ''}`} />
          </button>

          {userOpen && (
            <div className="absolute top-full right-0 mt-1.5 w-52 bg-gray-900 border border-gray-700/60 rounded-xl shadow-2xl z-50 overflow-hidden">
              {/* Header */}
              <div className="px-4 py-3 border-b border-gray-700/40">
                <div className="flex items-center gap-2.5 mb-1">
                  <div className="w-8 h-8 rounded-full bg-yellow-400/20 border border-yellow-500/30 flex items-center justify-center text-yellow-300 font-bold text-sm shrink-0">
                    {initials}
                  </div>
                  <div>
                    <div className="text-xs text-white font-medium truncate max-w-32">{user?.email}</div>
                    <div className={`text-xs mt-0.5 ${role === 'Solar Operator' ? 'text-yellow-400' : 'text-blue-400'}`}>
                      {role}
                    </div>
                  </div>
                </div>
              </div>

              {/* Menu items */}
              <div className="py-1">
                <button
                  onClick={() => { navigate('/settings'); setUserOpen(false); }}
                  className="w-full flex items-center gap-2.5 text-xs text-gray-400 hover:text-gray-200 hover:bg-gray-800/60 px-4 py-2.5 transition-all"
                >
                  <User size={13} className="text-gray-500" /> Profile
                </button>
                <button
                  onClick={() => { navigate('/settings'); setUserOpen(false); }}
                  className="w-full flex items-center gap-2.5 text-xs text-gray-400 hover:text-gray-200 hover:bg-gray-800/60 px-4 py-2.5 transition-all"
                >
                  <Settings size={13} className="text-gray-500" /> Settings
                </button>
              </div>

              <div className="border-t border-gray-700/40 py-1">
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 text-xs text-red-400 hover:text-red-300 hover:bg-red-900/20 px-4 py-2.5 transition-all"
                >
                  <LogOut size={13} /> Logout
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
