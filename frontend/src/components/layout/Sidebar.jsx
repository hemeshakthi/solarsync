import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Sun, Factory, Battery,
  ShoppingCart, Bell, FileText, Settings, Zap, Menu, X,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';

const NAV = [
  { to: '/overview',    icon: LayoutDashboard, label: 'Overview',    roles: ['Solar Operator', 'Factory Manager'] },
  { to: '/solar',       icon: Sun,             label: 'Solar Plant', roles: ['Solar Operator'] },
  { to: '/factories',   icon: Factory,         label: 'Factories',   roles: ['Solar Operator', 'Factory Manager'] },
  { to: '/storage',     icon: Battery,         label: 'Storage',     roles: ['Solar Operator', 'Factory Manager'] },
  { to: '/marketplace', icon: ShoppingCart,    label: 'Marketplace', roles: ['Solar Operator', 'Factory Manager'] },
  { to: '/alerts',      icon: Bell,            label: 'Alerts',      roles: ['Solar Operator', 'Factory Manager'] },
  { to: '/audit',       icon: FileText,        label: 'Audit Log',   roles: ['Solar Operator', 'Factory Manager'] },
  { to: '/settings',    icon: Settings,        label: 'Settings',    roles: ['Solar Operator', 'Factory Manager'] },
];

const ROLE_STYLE = {
  'Solar Operator':  'bg-yellow-400/15 text-yellow-400 border-yellow-500/30',
  'Factory Manager': 'bg-blue-400/15 text-blue-400 border-blue-500/30',
};

// Shared nav link list — used by both mobile and desktop
function NavLinks({ role, onNavigate }) {
  const visible = NAV.filter((n) => !role || n.roles.includes(role));
  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto">
      {visible.map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          title={label}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-2.5 mx-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-all ${
              isActive
                ? 'bg-yellow-400/15 text-yellow-300 border border-yellow-500/25'
                : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800/60'
            }`
          }
        >
          <Icon size={15} className="shrink-0" />
          <span className="nav-label">{label}</span>
        </NavLink>
      ))}
    </div>
  );
}

function RoleBadge({ role, showLabel }) {
  if (!role) return null;
  const cls = ROLE_STYLE[role] ?? 'bg-gray-700/40 text-gray-400 border-gray-600/30';
  return (
    <div className="px-2 pt-3 mt-auto border-t border-gray-700/40">
      <div className={`text-xs px-2 py-1.5 rounded-lg border font-medium text-center ${cls}`}>
        {showLabel ? role : role?.split(' ')[0]}
      </div>
    </div>
  );
}

export default function Sidebar() {
  const { role } = useAuthStore();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      {/* ── Mobile hamburger toggle ─────────────────────────────────────── */}
      <button
        className="lg:hidden fixed top-2 left-2 z-50 w-9 h-9 flex items-center justify-center bg-gray-900 border border-gray-700/60 rounded-lg text-gray-400 hover:text-gray-200 transition-colors"
        onClick={() => setMobileOpen((v) => !v)}
        aria-label="Toggle navigation"
      >
        {mobileOpen ? <X size={16} /> : <Menu size={16} />}
      </button>

      {/* ── Mobile backdrop ────────────────────────────────────────────── */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 z-40"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* ── Mobile sidebar (full labels, slides in) ────────────────────── */}
      <aside
        className={`lg:hidden fixed top-0 left-0 z-40 h-full w-56 bg-gray-900 border-r border-gray-700/50 flex flex-col py-3 gap-1 transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Logo row */}
        <div className="flex items-center gap-2 px-3 pb-3 mb-1 border-b border-gray-700/40">
          <div className="shrink-0 w-7 h-7 bg-yellow-400/10 border border-yellow-500/30 rounded-lg flex items-center justify-center">
            <Zap size={14} className="text-yellow-400" />
          </div>
          <span className="text-yellow-400 font-bold text-sm tracking-wide">SolarSync</span>
        </div>
        <style>{`.nav-label { display: block; }`}</style>
        <NavLinks role={role} onNavigate={() => setMobileOpen(false)} />
        <RoleBadge role={role} showLabel />
      </aside>

      {/* ── Desktop sidebar (icon-only on lg, full on xl) ──────────────── */}
      <aside className="hidden lg:flex w-14 xl:w-52 shrink-0 bg-gray-900/80 border-r border-gray-700/50 flex-col py-3 gap-1">
        {/* Logo row */}
        <div className="flex items-center gap-2 px-3 pb-3 mb-1 border-b border-gray-700/40">
          <div className="shrink-0 w-7 h-7 bg-yellow-400/10 border border-yellow-500/30 rounded-lg flex items-center justify-center">
            <Zap size={14} className="text-yellow-400" />
          </div>
          <span className="hidden xl:block text-yellow-400 font-bold text-sm tracking-wide">SolarSync</span>
        </div>

        {/* Hide labels on lg, show on xl */}
        <style>{`
          @media (min-width: 1024px) and (max-width: 1279px) { .nav-label { display: none; } }
          @media (min-width: 1280px) { .nav-label { display: block; } }
        `}</style>
        <NavLinks role={role} onNavigate={() => {}} />

        {/* Role badge */}
        <div className="px-2 pt-3 mt-auto border-t border-gray-700/40">
          {role && (
            <div className={`text-xs px-2 py-1.5 rounded-lg border font-medium text-center ${ROLE_STYLE[role] ?? 'bg-gray-700/40 text-gray-400 border-gray-600/30'}`}>
              <span>{role === 'Solar Operator' ? '☀️' : '🏭'}</span>
              <span className="hidden xl:inline ml-1">{role}</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
