/**
 * Czech locale formatting helpers for numbers, durations, and dates.
 */

const INT_FMT = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
const DEC1_FMT = new Intl.NumberFormat('cs-CZ', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function fmtInt(n) {
  return INT_FMT.format(Math.round(Number(n) || 0));
}

export function fmtDec1(n) {
  return DEC1_FMT.format(Number(n) || 0);
}

export function fmtDuration(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h === 0) return `${m} min`;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

export function fmtDateCz(ymd) {
  if (!ymd) return '';
  const parts = String(ymd).slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  return `${Number(parts[2])}. ${Number(parts[1])}. ${parts[0]}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
