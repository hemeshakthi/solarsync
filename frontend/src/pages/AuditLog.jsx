import { useState, useMemo } from 'react';
import { ScrollText, Trash2, Download, Search, CheckCircle, XCircle, User, Shield } from 'lucide-react';
import { useAuditStore } from '../store/auditStore';
import toast from 'react-hot-toast';

// ── Color config ──────────────────────────────────────────────────────────────

const ACTION_COLOR = {
  'Panel Tilt Override':           'text-yellow-300 bg-yellow-900/20 border-yellow-700/30',
  'Panel Tilt Reset':              'text-yellow-200 bg-yellow-900/10 border-yellow-800/20',
  'Battery Mode Change':           'text-green-300  bg-green-900/20  border-green-700/30',
  'Battery Charge Initiated':      'text-green-300  bg-green-900/20  border-green-700/30',
  'Battery Discharge Initiated':   'text-orange-300 bg-orange-900/20 border-orange-700/30',
  'Factory Notification Sent':     'text-purple-300 bg-purple-900/20 border-purple-700/30',
  'Marketplace Offer Published':   'text-blue-300   bg-blue-900/20   border-blue-700/30',
  'Marketplace Offer Closed':      'text-gray-400   bg-gray-800/30   border-gray-700/30',
  'Marketplace Offer Accepted':    'text-cyan-300   bg-cyan-900/20   border-cyan-700/30',
  'Machine Load Override':         'text-sky-300    bg-sky-900/20    border-sky-700/30',
  'Air Pressure Build':            'text-sky-300    bg-sky-900/20    border-sky-700/30',
  'Air Pressure Released':         'text-sky-200    bg-sky-900/10    border-sky-800/20',
  'Thermal Overcool Activated':    'text-blue-300   bg-blue-900/20   border-blue-700/30',
  'Water Tanks Filled':            'text-teal-300   bg-teal-900/20   border-teal-700/30',
};

const ROLE_STYLE = {
  'Solar Operator':  'bg-yellow-400/15 text-yellow-300',
  'Factory Manager': 'bg-blue-400/15   text-blue-300',
  'System':          'bg-gray-700/50   text-gray-400',
};

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AuditLog() {
  const { logs, clearLogs, exportCSV } = useAuditStore();
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    if (!search.trim()) return logs;
    const q = search.toLowerCase();
    return logs.filter((l) =>
      l.action.toLowerCase().includes(q) ||
      (l.user  ?? '').toLowerCase().includes(q) ||
      (l.role  ?? '').toLowerCase().includes(q) ||
      (l.status ?? '').toLowerCase().includes(q) ||
      Object.values(l.details ?? {}).some((v) => String(v).toLowerCase().includes(q))
    );
  }, [logs, search]);

  const handleClear = () => {
    clearLogs();
    toast.success('Audit log cleared');
  };

  const handleExport = () => {
    if (logs.length === 0) { toast.error('No entries to export'); return; }
    exportCSV();
    toast.success(`Exported ${logs.length} entries as CSV`);
  };

  return (
    <div className="p-4 max-w-6xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div>
          <h1 className="text-white font-bold text-lg flex items-center gap-2">
            <ScrollText size={20} className="text-blue-400" /> Audit Log
          </h1>
          <p className="text-gray-500 text-xs mt-0.5">
            {logs.length} recorded action{logs.length !== 1 ? 's' : ''} this session
            {search && filtered.length !== logs.length && (
              <span className="ml-1 text-yellow-400">· showing {filtered.length} match{filtered.length !== 1 ? 'es' : ''}</span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExport}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-green-400 border border-green-700/40 rounded-lg hover:bg-green-900/20 transition-all"
          >
            <Download size={12} /> Export CSV
          </button>
          {logs.length > 0 && (
            <button
              onClick={handleClear}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-400 border border-red-700/40 rounded-lg hover:bg-red-900/20 transition-all"
            >
              <Trash2 size={12} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search actions, users, parameters…"
          className="w-full pl-8 pr-4 py-2 text-sm bg-gray-800/60 border border-gray-700/40 rounded-xl text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500/50 transition-all"
        />
      </div>

      {/* Table header */}
      {filtered.length > 0 && (
        <div className="grid grid-cols-[140px_1fr_80px_120px_100px] gap-3 text-xs text-gray-600 font-medium uppercase tracking-wider mb-2 px-3">
          <span>Timestamp</span>
          <span>Action / Parameters</span>
          <span>Role</span>
          <span>User</span>
          <span>Status</span>
        </div>
      )}

      {/* Log entries */}
      {filtered.length === 0 ? (
        <div className="text-center py-16">
          <ScrollText size={40} className="text-gray-700 mx-auto mb-3" />
          <p className="text-gray-600 text-sm">
            {search ? 'No entries match your search' : 'No actions recorded yet'}
          </p>
          <p className="text-gray-700 text-xs mt-1">
            {search ? 'Try a different keyword' : 'Actions on Solar Plant, Factories, Storage, and Marketplace appear here'}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {filtered.map((log) => {
            const colorCls  = ACTION_COLOR[log.action] ?? 'text-gray-300 bg-gray-800/30 border-gray-700/30';
            const roleCls   = ROLE_STYLE[log.role] ?? ROLE_STYLE.System;
            const params    = Object.entries(log.details ?? {});
            const isSuccess = !log.status || log.status === 'Success';

            return (
              <div
                key={log.id}
                className={`border rounded-xl p-3 grid grid-cols-[140px_1fr_80px_120px_100px] gap-3 items-start ${colorCls}`}
              >
                {/* Timestamp */}
                <div className="font-mono text-xs text-gray-500 leading-tight pt-0.5">
                  <div>{log.timestamp.split(' ')[0]}</div>
                  <div className="text-gray-400 font-semibold">{log.timestamp.split(' ')[1]}</div>
                </div>

                {/* Action + params */}
                <div>
                  <div className="font-medium text-sm leading-tight">{log.action}</div>
                  {params.length > 0 && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                      {params.map(([k, v]) => (
                        <span key={k} className="text-xs text-gray-500">
                          <span className="text-gray-600">{k}:</span>{' '}
                          <span className="text-gray-300">{String(v)}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {log.response && (
                    <div className="text-xs text-gray-600 mt-1 italic">{log.response}</div>
                  )}
                </div>

                {/* Role */}
                <div>
                  <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${roleCls}`}>
                    {log.role ?? 'System'}
                  </span>
                </div>

                {/* User */}
                <div className="flex items-center gap-1 text-gray-500 text-xs">
                  <User size={10} className="shrink-0" />
                  <span className="truncate">{log.user}</span>
                </div>

                {/* Status */}
                <div className="flex items-center gap-1">
                  {isSuccess
                    ? <CheckCircle size={12} className="text-green-400 shrink-0" />
                    : <XCircle    size={12} className="text-red-400 shrink-0" />
                  }
                  <span className={`text-xs font-medium ${isSuccess ? 'text-green-400' : 'text-red-400'}`}>
                    {log.status ?? 'Success'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
