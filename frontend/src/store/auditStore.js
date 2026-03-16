import { create } from 'zustand';
import { format } from 'date-fns';

function currentUser() {
  try {
    const u = JSON.parse(localStorage.getItem('solarSync_user') || '{}');
    return { email: u.email ?? 'System', role: u.role ?? 'System' };
  } catch {
    return { email: 'System', role: 'System' };
  }
}

export const useAuditStore = create((set, get) => ({
  logs: [],

  /**
   * addLog(action, details, status, response)
   * All params after action are optional.
   */
  addLog: (action, details = {}, status = 'Success', response = '') => {
    const { email, role } = currentUser();
    const entry = {
      id: Date.now(),
      timestamp: format(new Date(), 'yyyy-MM-dd HH:mm:ss'),
      action,
      details,
      status,
      response,
      user: email,
      role,
    };
    set((state) => ({ logs: [entry, ...state.logs].slice(0, 200) }));
  },

  clearLogs: () => set({ logs: [] }),

  exportCSV: () => {
    const { logs } = get();
    const header = 'Timestamp,User,Role,Action,Parameters,Status,Response';
    const rows = logs.map((log) => {
      const params = Object.entries(log.details ?? {})
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      return [
        log.timestamp,
        log.user,
        log.role ?? 'System',
        `"${log.action}"`,
        `"${params}"`,
        log.status ?? 'Success',
        `"${log.response ?? ''}"`,
      ].join(',');
    });
    const csv  = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `solarsync-audit-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
}));
