import { useState } from 'react';
import {
  Settings as SettingsIcon, User, Bell, Monitor, Shield, Download, Trash2,
} from 'lucide-react';
import { useAuthStore }  from '../store/authStore';
import { useAuditStore } from '../store/auditStore';
import toast from 'react-hot-toast';

// ── Persist helpers ───────────────────────────────────────────────────────────

function loadPref(key, def) {
  try {
    const raw = localStorage.getItem(`solarSync_pref_${key}`);
    return raw !== null ? JSON.parse(raw) : def;
  } catch {
    return def;
  }
}

function savePref(key, value) {
  localStorage.setItem(`solarSync_pref_${key}`, JSON.stringify(value));
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Section({ title, icon, children }) {
  return (
    <div className="bg-gray-900/60 border border-gray-700/40 rounded-xl p-5">
      <h2 className="text-white font-semibold text-sm flex items-center gap-2 mb-4">
        {icon}{title}
      </h2>
      {children}
    </div>
  );
}

function Row({ label, desc, children }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-gray-800/60 last:border-0 last:pb-0">
      <div>
        <div className="text-gray-300 text-sm">{label}</div>
        {desc && <div className="text-gray-600 text-xs mt-0.5">{desc}</div>}
      </div>
      <div className="shrink-0 ml-4">{children}</div>
    </div>
  );
}

function Toggle({ prefKey, defaultVal, label }) {
  const [on, setOn] = useState(() => loadPref(prefKey, defaultVal));

  const toggle = () => {
    const next = !on;
    setOn(next);
    savePref(prefKey, next);
    toast.success(`${label}: ${next ? 'enabled' : 'disabled'}`, { duration: 1200 });
  };

  return (
    <button
      onClick={toggle}
      className={`relative w-9 h-5 rounded-full border transition-all ${
        on ? 'bg-yellow-500/80 border-yellow-500/50' : 'bg-gray-700 border-gray-600/50'
      }`}
    >
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-4' : 'left-0.5'}`} />
    </button>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Settings() {
  const { user, role, logout } = useAuthStore();
  const { logs, exportCSV, clearLogs } = useAuditStore();

  const handleExportAll = () => {
    if (logs.length === 0) {
      toast.error('No audit data to export');
      return;
    }
    exportCSV();
    toast.success(`Exported ${logs.length} audit entries as CSV`);
  };

  const handleClearCache = () => {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith('solarSync_pref_'));
    keys.forEach((k) => localStorage.removeItem(k));
    toast.success('Preferences cache cleared');
  };

  return (
    <div className="p-4 max-w-2xl">
      <div className="mb-5">
        <h1 className="text-white font-bold text-lg flex items-center gap-2">
          <SettingsIcon size={20} className="text-gray-400" /> Settings
        </h1>
        <p className="text-gray-500 text-xs mt-0.5">Account, notifications, and application preferences</p>
      </div>

      <div className="space-y-4">

        {/* Account */}
        <Section title="Account" icon={<User size={15} className="text-gray-400" />}>
          <Row label="Email" desc="Your login email">
            <span className="text-gray-400 text-sm font-mono">{user?.email ?? '—'}</span>
          </Row>
          <Row label="Role" desc="Access level (read-only)">
            <span className={`text-sm font-medium ${role === 'Solar Operator' ? 'text-yellow-400' : 'text-blue-400'}`}>
              {role ?? '—'}
            </span>
          </Row>
          <Row label="Session" desc="Authentication storage">
            <span className="text-gray-500 text-xs">localStorage (demo mode)</span>
          </Row>
          <Row label="Sign out" desc="Clear session and return to login">
            <button
              onClick={logout}
              className="text-xs text-red-400 border border-red-700/40 px-2.5 py-1 rounded-lg hover:bg-red-900/20 transition-all"
            >
              Sign out
            </button>
          </Row>
        </Section>

        {/* Notifications */}
        <Section title="Notifications" icon={<Bell size={15} className="text-gray-400" />}>
          <Row label="Critical alerts" desc="Frequency deviations, curtailments">
            <Toggle prefKey="notif_critical" defaultVal={true} label="Critical alerts" />
          </Row>
          <Row label="Warning alerts" desc="Curtailment risk, battery low">
            <Toggle prefKey="notif_warning" defaultVal={true} label="Warning alerts" />
          </Row>
          <Row label="Info events" desc="Status changes, manual overrides">
            <Toggle prefKey="notif_info" defaultVal={false} label="Info events" />
          </Row>
          <Row label="Deficit playbook" desc="Show playbook when solar deficit risk > 60%">
            <Toggle prefKey="notif_deficit" defaultVal={true} label="Deficit playbook" />
          </Row>
          <Row label="Sound" desc="Play alert sound on critical events">
            <Toggle prefKey="notif_sound" defaultVal={false} label="Sound" />
          </Row>
        </Section>

        {/* Display */}
        <Section title="Display" icon={<Monitor size={15} className="text-gray-400" />}>
          <Row label="Dark theme" desc="Always-on dark mode">
            <Toggle prefKey="display_dark" defaultVal={true} label="Dark theme" />
          </Row>
          <Row label="Compact sidebar" desc="Icon-only sidebar at ≥1280px">
            <Toggle prefKey="display_compact" defaultVal={false} label="Compact sidebar" />
          </Row>
          <Row label="Animate charts" desc="Smooth transitions on chart updates">
            <Toggle prefKey="display_animate" defaultVal={true} label="Animate charts" />
          </Row>
          <Row label="Explainability panel" desc="Show AI reasoning when curtailment risk > 50%">
            <Toggle prefKey="display_explain" defaultVal={true} label="Explainability panel" />
          </Row>
        </Section>

        {/* Data & Security */}
        <Section title="Data & Security" icon={<Shield size={15} className="text-gray-400" />}>
          <Row label="Backend URL" desc="WebSocket and REST endpoint">
            <span className="text-gray-500 text-xs font-mono">localhost:8000</span>
          </Row>
          <Row label="Reconnect interval" desc="WebSocket retry delay">
            <span className="text-gray-500 text-xs font-mono">3 seconds</span>
          </Row>
          <Row label="History limit" desc="Maximum data points in memory">
            <span className="text-gray-500 text-xs font-mono">200 frames</span>
          </Row>
          <Row label="Audit entries" desc="Actions logged this session">
            <span className="text-gray-400 text-xs font-mono">{logs.length} / 200</span>
          </Row>
          <Row label="Version" desc="Frontend release">
            <span className="text-gray-500 text-xs font-mono">v2.1.0</span>
          </Row>
        </Section>

        {/* Data export */}
        <Section title="Data Export" icon={<Download size={15} className="text-gray-400" />}>
          <Row label="Export audit log" desc={`Download ${logs.length} recorded actions as CSV`}>
            <button
              onClick={handleExportAll}
              className="flex items-center gap-1.5 text-xs text-green-400 border border-green-700/40 px-2.5 py-1 rounded-lg hover:bg-green-900/20 transition-all"
            >
              <Download size={11} /> Export CSV
            </button>
          </Row>
          <Row label="Clear cache" desc="Remove all saved preferences from localStorage">
            <button
              onClick={handleClearCache}
              className="flex items-center gap-1.5 text-xs text-gray-500 border border-gray-700/40 px-2.5 py-1 rounded-lg hover:bg-gray-800/40 transition-all"
            >
              <Trash2 size={11} /> Clear Cache
            </button>
          </Row>
        </Section>

      </div>
    </div>
  );
}
