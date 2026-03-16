export function formatSimTime(h) {
  if (h == null) return '--:--';
  const hour = Math.floor(h % 24);
  const min  = Math.round((h % 1) * 60);
  return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function pctColor(pct, danger = 90, warn = 70) {
  if (pct >= danger) return 'text-red-400';
  if (pct >= warn)   return 'text-yellow-400';
  return 'text-green-400';
}

export function freqColor(hz) {
  return Math.abs(hz - 50) > 0.10 ? 'text-red-400' : 'text-green-400';
}
