const csNumber = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
const csInt = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });

export function formatMetricValue(value, metric) {
  const num = Number(value || 0);
  if (metric === 'load') return `${csInt.format(Math.round(num))} TSS`;
  if (metric === 'time') return `${csNumber.format(num)} h`;
  if (metric === 'distance') return `${csNumber.format(num)} km`;
  if (metric === 'ctl') return `${csNumber.format(num)} CTL`;
  if (metric === 'sessions') return `${csInt.format(Math.round(num))}×`;
  return csNumber.format(num);
}

export function formatShortDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '–';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${Number(parts[2])}. ${Number(parts[1])}.`;
}

export function formatFullDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '–';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${Number(parts[2])}. ${Number(parts[1])}. ${parts[0]}`;
}

export function formatRelativeSync(isoTimestamp) {
  if (!isoTimestamp) return 'Nesynchronizováno';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(isoTimestamp).getTime()) / 1000));
  if (diffSec < 60) return 'Právě synchronizováno';
  if (diffSec < 3600) return `Před ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `Před ${Math.floor(diffSec / 3600)} h`;
  return `Před ${Math.floor(diffSec / 86400)} dny`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
