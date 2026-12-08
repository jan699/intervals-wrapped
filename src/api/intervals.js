/**
 * Intervals.icu REST API client.
 * Uses Basic Auth (username: "API_KEY", password: <apiKey>).
 * Automatically prefers the local dev proxy `/api/intervals` when available,
 * and falls back to direct `https://intervals.icu/api/v1` for static deployments.
 */

function isLocalServer() {
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

function buildAuthHeader(apiKey) {
  return `Basic ${btoa(`API_KEY:${apiKey.trim()}`)}`;
}

async function fetchJsonWithFallback(path, authHeader) {
  const endpoints = isLocalServer()
    ? [`/api/intervals${path}`, `https://intervals.icu/api/v1${path}`]
    : [`https://intervals.icu/api/v1${path}`];

  let lastError = null;

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
        },
      });

      if (res.status === 401 || res.status === 403) {
        throw new Error(
          'Neplatný API klíč nebo Athlete ID (HTTP ' +
            res.status +
            '). Zkontroluj údaje v Intervals.icu → Settings → Developer Settings.'
        );
      }

      if (res.status === 404) {
        throw new Error(
          'Účet nebyl nalezen (HTTP 404). Zkus zadat Athlete ID ve tvaru např. i12345 nebo ponech pole prázdné (použije se 0).'
        );
      }

      if (!res.ok) {
        throw new Error(`Intervals.icu API vrátilo chybu HTTP ${res.status}.`);
      }

      return await res.json();
    } catch (err) {
      lastError = err;
      // Do not fallback on explicit auth/404 errors
      if (err instanceof Error && /HTTP (401|403|404)/.test(err.message)) {
        throw err;
      }
    }
  }

  throw new Error(
    lastError instanceof Error
      ? `Nepodařilo se načíst data z Intervals.icu (${lastError.message}). Pokud používáš statický hosting a blokuje tě CORS, zkus nahrát CSV export.`
      : 'Nepodařilo se spojit s Intervals.icu API.'
  );
}

export async function fetchIntervalsData({ athleteId, apiKey, oldest, newest }) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Zadej prosím svůj Intervals.icu API klíč.');
  }

  const cleanId = (athleteId || '').trim() || '0';
  const authHeader = buildAuthHeader(cleanKey);
  const rangeParams = `?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(newest)}`;

  const [athleteResult, activitiesResult, wellnessResult] = await Promise.allSettled([
    fetchJsonWithFallback(`/athlete/${encodeURIComponent(cleanId)}`, authHeader),
    fetchJsonWithFallback(
      `/athlete/${encodeURIComponent(cleanId)}/activities${rangeParams}`,
      authHeader
    ),
    fetchJsonWithFallback(
      `/athlete/${encodeURIComponent(cleanId)}/wellness${rangeParams}`,
      authHeader
    ),
  ]);

  if (activitiesResult.status === 'rejected') {
    throw activitiesResult.reason;
  }

  const rawActivities = Array.isArray(activitiesResult.value) ? activitiesResult.value : [];
  // Filter out Strava stub records that have no metrics (Intervals API omits Strava fields per Strava ToS)
  const validActivities = rawActivities.filter(
    (a) => a && (Number(a.moving_time) > 0 || Number(a.elapsed_time) > 0 || Number(a.distance) > 0)
  );

  if (validActivities.length === 0) {
    if (rawActivities.length > 0) {
      throw new Error(
        'Všechny aktivity z tohoto období pocházejí ze Stravy, kterou Intervals.icu API kvůli podmínkám Stravy nesmí vracet. Stáhni si místo toho CSV export v Intervals.icu (Aktivity → Možnosti → CSV) a nahraj ho v záložce CSV.'
      );
    }
    throw new Error(
      `Za vybrané období (${oldest} až ${newest}) nebyly nalezeny žádné aktivity.`
    );
  }

  const athleteName =
    athleteResult.status === 'fulfilled' && athleteResult.value?.name
      ? athleteResult.value.name
      : cleanId === '0'
        ? 'Sportovec'
        : `Atlet ${cleanId}`;

  const wellness =
    wellnessResult.status === 'fulfilled' && Array.isArray(wellnessResult.value)
      ? wellnessResult.value
      : [];

  return {
    athleteName,
    activities: validActivities,
    wellness,
    omittedStravaCount: rawActivities.length - validActivities.length,
  };
}
