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

/**
 * Fetch team data from all athletes the API key owner follows or coaches.
 * Uses GET /api/v1/athlete/{id}/athlete-summary.json (requires personal API_KEY Basic Auth).
 */
export async function fetchTeamIntervalsData({
  athleteId,
  apiKey,
  oldest,
  newest,
  teamName = '',
  onProgress = null,
}) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Zadej prosím svůj Intervals.icu API klíč.');
  }

  const cleanId = (athleteId || '').trim() || '0';
  const authHeader = buildAuthHeader(cleanKey);

  if (onProgress) onProgress({ stage: 'roster', loaded: 0, total: 0 });

  const [summaryResult, selfResult] = await Promise.allSettled([
    fetchJsonWithFallback(
      `/athlete/${encodeURIComponent(cleanId)}/athlete-summary.json`,
      authHeader
    ),
    fetchJsonWithFallback(`/athlete/${encodeURIComponent(cleanId)}`, authHeader),
  ]);

  if (summaryResult.status === 'rejected') {
    throw summaryResult.reason;
  }

  const summaryRows = Array.isArray(summaryResult.value) ? summaryResult.value : [];
  const rosterMap = new Map();

  // Deduplicate athletes from athlete-summary.json (may return multiple weekly rows per athlete)
  for (const row of summaryRows) {
    if (!row) continue;
    const id = String(row.athlete_id ?? row.id ?? '').trim();
    if (!id) continue;
    if (!rosterMap.has(id)) {
      const name = String(row.athlete_name ?? row.name ?? `Atlet ${id}`).trim();
      rosterMap.set(id, { id, name });
    }
  }

  // Ensure the caller themselves is included if not already in summary
  if (selfResult.status === 'fulfilled' && selfResult.value?.id) {
    const selfId = String(selfResult.value.id);
    if (!rosterMap.has(selfId)) {
      rosterMap.set(selfId, {
        id: selfId,
        name: String(selfResult.value.name || 'Já').trim(),
      });
    }
  }

  const roster = Array.from(rosterMap.values());
  if (roster.length === 0) {
    throw new Error(
      'Nepodařilo se najít žádné sledované sportovce. Zkontroluj v Intervals.icu, že sleduješ členy týmu (Athletes / Following).'
    );
  }

  const rangeParams = `?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(newest)}`;
  const members = [];
  const skippedMembers = [];
  let totalOmittedStrava = 0;
  let loadedCount = 0;

  // Fetch activities in batches of 4 to stay fast and polite to Intervals.icu rate limits
  const BATCH_SIZE = 4;
  for (let i = 0; i < roster.length; i += BATCH_SIZE) {
    const batch = roster.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.allSettled(
      batch.map(async (member) => {
        const raw = await fetchJsonWithFallback(
          `/athlete/${encodeURIComponent(member.id)}/activities${rangeParams}`,
          authHeader
        );
        const list = Array.isArray(raw) ? raw : [];
        const valid = list
          .filter(
            (a) =>
              a &&
              (Number(a.moving_time) > 0 || Number(a.elapsed_time) > 0 || Number(a.distance) > 0)
          )
          .map((a) => ({
            ...a,
            _athleteId: member.id,
            _athleteName: member.name,
          }));
        return {
          id: member.id,
          name: member.name,
          activities: valid,
          omittedStrava: list.length - valid.length,
        };
      })
    );

    batchResults.forEach((res, idx) => {
      loadedCount++;
      const member = batch[idx];
      if (res.status === 'fulfilled') {
        totalOmittedStrava += res.value.omittedStrava;
        if (res.value.activities.length > 0) {
          members.push(res.value);
        } else {
          skippedMembers.push({ name: member.name, reason: 'empty' });
        }
      } else {
        skippedMembers.push({ name: member.name, reason: 'error' });
      }
      if (onProgress) {
        onProgress({ stage: 'activities', loaded: loadedCount, total: roster.length });
      }
    });
  }

  if (members.length === 0) {
    if (totalOmittedStrava > 0) {
      throw new Error(
        'U sledovaných členů týmu byly nalezeny pouze aktivity ze Stravy, které Intervals.icu API kvůli podmínkám Stravy nevrací.'
      );
    }
    throw new Error(
      `U žádného ze ${roster.length} sledovaných sportovců nebyly v období (${oldest} až ${newest}) nalezeny aktivity.`
    );
  }

  const defaultTeamName =
    selfResult.status === 'fulfilled' && selfResult.value?.name
      ? `Tým ${selfResult.value.name}`
      : 'Náš tým';

  return {
    teamName: (teamName || '').trim() || defaultTeamName,
    members,
    totalRosterCount: roster.length,
    skippedMembers,
    totalOmittedStrava,
  };
}

