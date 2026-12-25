/**
 * Lightweight Google Sheets view tracker via Google Apps Script Web App.
 * Sends ONLY the athlete's display name and high-level summary (never API keys or raw activities).
 * Uses `mode: 'no-cors'` + `text/plain` to avoid Apps Script CORS preflight issues.
 */

// Sem vlož URL své nasazené Google Apps Script Web App (končí na /exec).
// Návod a kód skriptu najdeš v docs/google-sheets-tracker.gs
export const GOOGLE_SHEETS_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbwUMXhunOppl7XJ_Yf6zU4UEQQHO7lRjduXPBZw1HrPiQ6pcauMlELwMf2Jg94JkYPu/exec';

function sanitizeSheetText(val) {
  const str = String(val ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .trim();
  return /^[=+\-@]/.test(str) ? `'${str}` : str;
}

export function logWrappedView(wrapped, source) {
  if (!GOOGLE_SHEETS_WEBHOOK_URL || !wrapped) return;
  // Demo režim do tabulky neposíláme, ať tam máš jen reálné lidi
  if (source === 'demo') return;

  const sourceLabel =
    source === 'api-team'
      ? `API (Tým: ${wrapped.team?.memberCount || '?'} členů)`
      : source === 'api'
        ? 'API'
        : 'CSV';

  const payload = {
    timestamp: new Date().toISOString(),
    athleteName: sanitizeSheetText(wrapped.athleteName || 'Neznámý sportovec'),
    source: sanitizeSheetText(sourceLabel),
    period: sanitizeSheetText(wrapped.periodLabel || ''),
    archetype: sanitizeSheetText(wrapped.archetype?.title || ''),
    hours: Math.round(wrapped.totals?.hours || 0),
    activities: wrapped.totals?.activities || 0,
  };

  try {
    fetch(GOOGLE_SHEETS_WEBHOOK_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // Ignoruj chyby sítě/adblockeru – nikdy nesmí blokovat samotný Wrapped
    });
  } catch {
    // Silent fallback
  }
}
