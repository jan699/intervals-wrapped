import { classifySportLayer, formatIsoDate } from './analytics.js';
import { computeTrackBounds, encodePolyline, sanitizeLatLngs, simplifyTrack } from './gpx.js';

const INTERVALS_BASE = 'https://intervals.icu/api/v1';

function buildAuthHeader(apiKey) {
  return `Basic ${Buffer.from(`API_KEY:${String(apiKey || '').trim()}`, 'utf8').toString('base64')}`;
}

async function fetchIntervalsJson(path, authHeader, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${INTERVALS_BASE}${path}`, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        'User-Agent': 'IntervalsArena/1.0',
      },
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `Neplatný API klíč nebo Athlete ID (HTTP ${res.status}). Zkontroluj údaje v Intervals.icu → Settings → Developer Settings.`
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
    if (err.name === 'AbortError') {
      throw new Error('Vypršel časový limit při připojování k Intervals.icu API.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeActivityRecord(raw) {
  const rawStart = String(raw.start_date_local || raw.start_date || raw.date || '').trim();
  const date = rawStart.slice(0, 10);
  const startDateLocal = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawStart) ? rawStart.slice(0, 25) : null;
  const type = String(raw.type || 'Workout').trim();
  const name = String(raw.name || type).trim();
  const description = String(raw.description || '').trim().slice(0, 2000);
  const source = raw.source ? String(raw.source).trim().toUpperCase() : null;
  return {
    id: String(raw.id || `${date}-${type}-${Math.random().toString(36).slice(2, 7)}`),
    date,
    ...(startDateLocal ? { start_date_local: startDateLocal } : {}),
    ...(source ? { source } : {}),
    type,
    name,
    description,
    layer: classifySportLayer(type, name, description),
    moving_time: Number(raw.moving_time ?? raw.elapsed_time ?? 0) || 0,
    distance: Number(raw.distance ?? 0) || 0,
    icu_training_load: Number(raw.icu_training_load ?? raw.training_load ?? raw.load ?? 0) || 0,
    average_heartrate: Number(raw.average_heartrate ?? 0) || 0,
    ...(raw.polyline ? { polyline: String(raw.polyline) } : {}),
    ...(Array.isArray(raw.bounds) && raw.bounds.length === 4 ? { bounds: raw.bounds } : {}),
    ...(raw.gpsChecked ? { gpsChecked: true } : {}),
    ...(raw.gpsSource ? { gpsSource: String(raw.gpsSource) } : {}),
  };
}

const QUEST_CATEGORIES = new Set(['WORKOUT', 'RACE_A', 'RACE_B', 'RACE_C', 'TARGET']);
const IGNORED_EVENT_CATEGORIES = new Set(['SICK', 'INJURED', 'HOLIDAY', 'SET_EFTP', 'SEASON_START']);

function isDecisionEvent(raw) {
  const normName = String(raw?.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/rozhodov/.test(normName)) return true;
  const normDesc = String(raw?.description || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /modelova\s+situace/.test(normDesc);
}

export function isTrackableCalendarEvent(raw) {
  if (!raw) return false;
  if (isDecisionEvent(raw)) return true;
  const cat = String(raw.category || '').toUpperCase();
  if (IGNORED_EVENT_CATEGORIES.has(cat)) return false;
  if (QUEST_CATEGORIES.has(cat)) return true;
  // Include custom calendar NOTE entries when they describe a workout (have sport type, duration, load, or text)
  if (cat === 'NOTE') {
    const hasMetrics = Number(raw.moving_time || raw.duration || raw.icu_training_load || 0) > 0;
    const hasType = Boolean(raw.type && String(raw.type).trim());
    const classified = classifySportLayer(raw.type, raw.name, raw.description);
    return hasMetrics || hasType || classified !== 'other';
  }
  return false;
}

export function normalizeEventRecord(raw) {
  const date = String(raw.start_date_local || raw.start_date || raw.date || '').slice(0, 10);
  const category = String(raw.category || 'WORKOUT').toUpperCase();
  const type = String(raw.type || 'Workout').trim();
  const name = String(raw.name || type || 'Plánovaný trénink').trim();
  const description = String(raw.description || '').trim().slice(0, 4000);
  return {
    id: String(raw.id || `ev-${date}-${type}-${Math.random().toString(36).slice(2, 7)}`),
    date,
    category,
    type,
    name,
    description,
    layer: classifySportLayer(type, name, description),
    moving_time: Number(raw.moving_time ?? raw.duration ?? 0) || 0,
    icu_training_load: Number(raw.icu_training_load ?? raw.load ?? 0) || 0,
    paired_activity_id: raw.paired_activity_id ? String(raw.paired_activity_id) : null,
  };
}

/**
 * Marks a 'Rozhodování' tactical situation as completed in Intervals.icu by creating
 * a manual activity with the player's A/B choice and reasoning in the description.
 */
export async function markDecisionDoneInIntervals({ athleteId, apiKey, event, choice, reason }) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Chybí Intervals.icu API klíč pro zápis odpovědi.');
  }
  const cleanId = String(athleteId || '').trim() || '0';
  const authHeader = buildAuthHeader(cleanKey);

  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(event?.date || ''))
    ? String(event.date)
    : formatIsoDate(new Date());

  const noteLines = [
    `Volba: ${choice}`,
    reason ? `Zdůvodnění: ${reason}` : '',
    '',
    'Odesláno přes Intervals Arena',
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && idx < arr.length - 1));

  const durationSec = Number(event?.moving_time) > 0 ? Number(event.moving_time) : 480;
  const payload = {
    name: event?.name || 'Rozhodování',
    type: event?.type || 'Other',
    start_date_local: `${dateStr}T12:00:00`,
    moving_time: durationSec,
    elapsed_time: durationSec,
    description: noteLines.join('\n'),
  };

  if (event?.id && /^\d+$/.test(String(event.id))) {
    payload.paired_event_id = Number(event.id);
    payload.external_id = `intervals-arena-event-${event.id}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(
      `${INTERVALS_BASE}/athlete/${encodeURIComponent(cleanId)}/activities/manual`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'IntervalsArena/1.0',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Intervals.icu zápis selhal (HTTP ${res.status}): ${text.slice(0, 180)}`);
    }

    const created = await res.json().catch(() => null);
    return {
      activityId: created?.id ? String(created.id) : null,
      date: dateStr,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches all athletes the API key owner follows or coaches (including themselves)
 * via GET /api/v1/athlete/0/athlete-summary.json.
 */
export async function fetchFollowedAthletes({ apiKey }) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Zadej prosím svůj Intervals.icu API klíč.');
  }
  const authHeader = buildAuthHeader(cleanKey);

  const [selfRes, summaryRes] = await Promise.allSettled([
    fetchIntervalsJson('/athlete/0', authHeader),
    fetchIntervalsJson('/athlete/0/athlete-summary.json', authHeader),
  ]);

  if (summaryRes.status === 'rejected' && selfRes.status === 'rejected') {
    throw summaryRes.reason;
  }

  const selfProfile = selfRes.status === 'fulfilled' ? selfRes.value : null;
  const selfId = selfProfile?.id ? String(selfProfile.id) : null;

  const byId = new Map();
  if (selfId) {
    byId.set(selfId, {
      athleteId: selfId,
      name: String(selfProfile?.name || `Atlet ${selfId}`).trim(),
      isSelf: true,
    });
  }

  const rawList =
    summaryRes.status === 'fulfilled' && Array.isArray(summaryRes.value) ? summaryRes.value : [];
  for (const item of rawList) {
    if (!item) continue;
    const id = String(item.athlete_id || item.id || '').trim();
    if (!id) continue;
    const name = String(item.athlete_name || item.name || `Atlet ${id}`).trim();
    if (!byId.has(id)) {
      byId.set(id, {
        athleteId: id,
        name,
        isSelf: id === selfId,
      });
    }
  }

  return [...byId.values()].sort(
    (a, b) => Number(b.isSelf) - Number(a.isSelf) || a.name.localeCompare(b.name, 'cs')
  );
}

/**
 * Posts a comment/note on an existing Intervals.icu activity via
 * POST /api/v1/activity/{activityId}/messages.
 */
export async function postActivityMessageInIntervals({ apiKey, activityId, text }) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey || !activityId) {
    throw new Error('Chybí API klíč nebo ID aktivity pro zápis komentáře.');
  }
  const authHeader = buildAuthHeader(cleanKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(
      `${INTERVALS_BASE}/activity/${encodeURIComponent(String(activityId))}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'IntervalsArena/1.0',
        },
        body: JSON.stringify({ content: String(text || '').trim() }),
        signal: controller.signal,
      }
    );

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Zápis komentáře do Intervals.icu selhal (HTTP ${res.status}): ${body.slice(0, 160)}`);
    }

    return { ok: true };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches athlete profile, recent activities (default 365 days), wellness (CTL/ATL),
 * and planned calendar events (past 365 days + 365 days ahead) directly from Intervals.icu.
 */
export async function syncAthleteFromIntervals({
  athleteId,
  apiKey,
  lookbackDays = 365,
  lookaheadDays = 365,
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Zadej prosím svůj Intervals.icu API klíč.');
  }

  const cleanId = String(athleteId || '').trim() || '0';
  const authHeader = buildAuthHeader(cleanKey);

  const now = new Date();
  const oldestDate = new Date(now);
  oldestDate.setDate(oldestDate.getDate() - lookbackDays);
  const futureDate = new Date(now);
  futureDate.setDate(futureDate.getDate() + lookaheadDays);

  const oldest = formatIsoDate(oldestDate);
  const newest = formatIsoDate(now);
  const futureNewest = formatIsoDate(futureDate);
  const rangeParams = `?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(newest)}`;
  const eventsParams = `?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(futureNewest)}`;

  const [athleteRes, activitiesRes, wellnessRes, eventsRes] = await Promise.allSettled([
    fetchIntervalsJson(`/athlete/${encodeURIComponent(cleanId)}`, authHeader),
    fetchIntervalsJson(`/athlete/${encodeURIComponent(cleanId)}/activities${rangeParams}`, authHeader),
    fetchIntervalsJson(`/athlete/${encodeURIComponent(cleanId)}/wellness${rangeParams}`, authHeader),
    fetchIntervalsJson(`/athlete/${encodeURIComponent(cleanId)}/events${eventsParams}`, authHeader),
  ]);

  if (activitiesRes.status === 'rejected') {
    throw activitiesRes.reason;
  }

  const rawActivities = Array.isArray(activitiesRes.value) ? activitiesRes.value : [];
  const validRaw = rawActivities.filter((a) => {
    if (!a) return false;
    const hasMetrics =
      Number(a.moving_time) > 0 ||
      Number(a.elapsed_time) > 0 ||
      Number(a.distance) > 0 ||
      Number(a.icu_training_load) > 0;
    if (hasMetrics) return true;
    // Skip Strava stubs (Intervals API hides Strava fields per Strava ToS),
    // but keep manual Intervals.icu workouts that have a custom name or description.
    const isStravaStub = String(a.source || '').toUpperCase() === 'STRAVA';
    return !isStravaStub && Boolean(a.name || a.description);
  });

  const activities = validRaw.map(normalizeActivityRecord).filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.date));

  const wellness =
    wellnessRes.status === 'fulfilled' && Array.isArray(wellnessRes.value)
      ? wellnessRes.value
          .filter((w) => w && (w.id || w.date))
          .map((w) => ({
            id: String(w.id || w.date).slice(0, 10),
            ctl: Number(w.ctl || 0) || 0,
            atl: Number(w.atl || 0) || 0,
          }))
      : [];

  const events =
    eventsRes.status === 'fulfilled' && Array.isArray(eventsRes.value)
      ? eventsRes.value
          .filter(isTrackableCalendarEvent)
          .map(normalizeEventRecord)
          .filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date))
      : [];

  const profile = athleteRes.status === 'fulfilled' ? athleteRes.value : null;
  const resolvedAthleteId = profile?.id ? String(profile.id) : cleanId;
  const profileName = profile?.name ? String(profile.name).trim() : null;

  return {
    athleteId: resolvedAthleteId,
    profileName,
    activities,
    wellness,
    events,
    omittedStravaCount: Math.max(0, rawActivities.length - validRaw.length),
  };
}

const INDOOR_NON_GPS_TYPES = new Set([
  'VirtualRide',
  'VirtualRun',
  'VirtualRow',
  'Treadmill',
  'WeightTraining',
  'Crossfit',
  'Yoga',
  'Pilates',
  'Workout',
  'RockClimbing',
  'HighIntensityIntervalTraining',
  'Elliptical',
  'StairStepper',
  'Other',
]);

export function isGpsCandidateActivity(act) {
  if (!act || !act.id) return false;
  if (act.gpsSource === 'gpx' || act.polyline) return false;
  if (String(act.id).startsWith('gpx-') || String(act.id).startsWith('demo-')) return false;
  if (String(act.source || '').toUpperCase() === 'STRAVA') return false;
  if (INDOOR_NON_GPS_TYPES.has(String(act.type || '').trim())) return false;
  if (Number(act.distance || 0) < 100) return false;
  return true;
}

/**
 * Fetches simplified GPS polyline & bounds for a single Intervals.icu activity via
 * GET /api/v1/activity/{id}/map.
 */
export async function fetchActivityMapFromIntervals({ activityId, apiKey }) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey || !activityId) return null;
  const authHeader = buildAuthHeader(cleanKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(
      `${INTERVALS_BASE}/activity/${encodeURIComponent(String(activityId))}/map`,
      {
        method: 'GET',
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
          'User-Agent': 'IntervalsArena/1.0',
        },
        signal: controller.signal,
      }
    );

    if (res.status === 404 || res.status === 204) {
      return { polyline: null, bounds: null };
    }
    if (res.status === 429) {
      const err = new Error('Intervals.icu rate limit (HTTP 429)');
      err.status = 429;
      throw err;
    }
    if (!res.ok) {
      return { polyline: null, bounds: null };
    }

    const data = await res.json().catch(() => null);
    const rawLatLngs = Array.isArray(data?.latlngs)
      ? data.latlngs
      : Array.isArray(data?.route)
      ? data.route
      : Array.isArray(data)
      ? data
      : [];

    const clean = sanitizeLatLngs(rawLatLngs);
    if (clean.length < 2) {
      return { polyline: null, bounds: null };
    }

    const simplified = simplifyTrack(clean, { toleranceDeg: 0.00018, maxPoints: 110 });
    return {
      polyline: encodePolyline(simplified),
      bounds: computeTrackBounds(simplified),
    };
  } catch (err) {
    if (err.status === 429) throw err;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Incrementally fetches missing GPS tracks for outdoor activities in throttled batches,
 * mutating the activity records in-place with polyline/bounds/gpsChecked.
 */
export async function syncMissingGpsTracks({
  activities,
  apiKey,
  maxPerSync = 35,
  fetchMapFn = fetchActivityMapFromIntervals,
}) {
  if (!Array.isArray(activities) || !apiKey) {
    return { checkedCount: 0, withGpsCount: 0, remainingCount: 0 };
  }

  const pending = activities
    .filter((a) => !a.gpsChecked && isGpsCandidateActivity(a))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const batch = pending.slice(0, maxPerSync);
  let checkedCount = 0;
  let withGpsCount = 0;

  const CONCURRENCY = 4;
  for (let i = 0; i < batch.length; i += CONCURRENCY) {
    const slice = batch.slice(i, i + CONCURRENCY);
    let hitRateLimit = false;

    await Promise.all(
      slice.map(async (act) => {
        try {
          const mapData = await fetchMapFn({ activityId: act.id, apiKey });
          if (mapData === null) return; // transient error -> retry next time
          act.gpsChecked = true;
          checkedCount += 1;
          if (mapData.polyline) {
            act.polyline = mapData.polyline;
            act.bounds = mapData.bounds;
            act.gpsSource = 'intervals';
            withGpsCount += 1;
          }
        } catch (err) {
          if (err?.status === 429) {
            hitRateLimit = true;
          }
        }
      })
    );

    if (hitRateLimit) break;
    if (i + CONCURRENCY < batch.length) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  const remainingCount = activities.filter((a) => !a.gpsChecked && isGpsCandidateActivity(a)).length;
  return { checkedCount, withGpsCount, remainingCount };
}

/**
 * Fetches missing GPS tracks round-robin across multiple players in a room,
 * optionally scoped to a date range (oldest..newest) and sport layer.
 */
export async function syncRoomGpsRoundRobin({
  playerEntries = [],
  maxBatch = 32,
  oldest = null,
  newest = null,
  layer = 'all',
  fetchMapFn = fetchActivityMapFromIntervals,
}) {
  const matchesFilter = (act) => {
    if (!act || act.gpsChecked || !isGpsCandidateActivity(act)) return false;
    const d = String(act.date || act.start_date_local || '').slice(0, 10);
    if (oldest && (!d || d < oldest)) return false;
    if (newest && (!d || d > newest)) return false;
    if (layer && layer !== 'all') {
      const actLayer = act.layer || classifySportLayer(act.type, act.name, act.description);
      if (actLayer !== layer) return false;
    }
    return true;
  };

  // Build per-player newest-first queues
  const queues = [];
  for (const entry of playerEntries) {
    if (!entry || !entry.apiKey || !Array.isArray(entry.activities)) continue;
    const items = entry.activities
      .filter(matchesFilter)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (items.length > 0) {
      queues.push({ apiKey: entry.apiKey, items, cursor: 0 });
    }
  }

  // Round-robin pick up to maxBatch tasks across all players
  const limit = Math.max(1, Math.min(40, Number(maxBatch) || 32));
  const selected = [];
  let progressed = true;
  while (selected.length < limit && progressed) {
    progressed = false;
    for (const q of queues) {
      if (selected.length >= limit) break;
      if (q.cursor < q.items.length) {
        selected.push({ act: q.items[q.cursor], apiKey: q.apiKey });
        q.cursor += 1;
        progressed = true;
      }
    }
  }

  let checkedCount = 0;
  let withGpsCount = 0;
  let rateLimited = false;

  const CONCURRENCY = 4;
  for (let i = 0; i < selected.length; i += CONCURRENCY) {
    const slice = selected.slice(i, i + CONCURRENCY);
    await Promise.all(
      slice.map(async ({ act, apiKey }) => {
        try {
          const mapData = await fetchMapFn({ activityId: act.id, apiKey });
          if (mapData === null) return; // transient error -> retry later
          act.gpsChecked = true;
          checkedCount += 1;
          if (mapData.polyline) {
            act.polyline = mapData.polyline;
            act.bounds = mapData.bounds;
            act.gpsSource = 'intervals';
            withGpsCount += 1;
          }
        } catch (err) {
          if (err?.status === 429) {
            rateLimited = true;
          }
        }
      })
    );

    if (rateLimited) break;
    if (i + CONCURRENCY < selected.length) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  let remainingCount = 0;
  for (const entry of playerEntries) {
    if (!entry || !entry.apiKey || !Array.isArray(entry.activities)) continue;
    remainingCount += entry.activities.filter(matchesFilter).length;
  }

  return { checkedCount, withGpsCount, remainingCount, rateLimited };
}

/**
 * Lightweight RFC 4180 CSV parser for Intervals.icu activity exports
 * (Activities → Options → Download CSV). Useful when workouts come from Strava.
 */
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function parseIntervalsCsv(csvText) {
  const rows = parseCsvRows(String(csvText || '').trim());
  if (rows.length < 2) {
    throw new Error('CSV soubor neobsahuje žádné záznamy aktivit.');
  }

  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase());
  const col = (...candidates) => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxDate = col('start_date_local', 'start_date', 'date');
  const idxType = col('type', 'sport');
  const idxName = col('name', 'title');
  const idxTime = col('moving_time', 'elapsed_time', 'duration');
  const idxDist = col('distance');
  const idxLoad = col('icu_training_load', 'training_load', 'load', 'tss');
  const idxCtl = col('icu_ctl', 'ctl');
  const idxAtl = col('icu_atl', 'atl');

  if (idxDate === -1) {
    throw new Error('CSV soubor neobsahuje sloupec s datem (start_date_local).');
  }

  const activities = [];
  const wellnessMap = new Map();

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r || r.length < 2) continue;
    const rawStartStr = String(r[idxDate] || '').trim();
    const rawDate = rawStartStr.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) continue;

    const movingTime = idxTime !== -1 ? Number(r[idxTime]) || 0 : 0;
    const distance = idxDist !== -1 ? Number(r[idxDist]) || 0 : 0;
    const load = idxLoad !== -1 ? Number(r[idxLoad]) || 0 : 0;
    if (movingTime <= 0 && distance <= 0 && load <= 0) continue;

    const type = idxType !== -1 ? r[idxType] : 'Workout';
    const name = idxName !== -1 ? r[idxName] : type;

    activities.push(
      normalizeActivityRecord({
        date: rawDate,
        start_date_local: rawStartStr,
        type,
        name,
        moving_time: movingTime,
        distance,
        icu_training_load: load,
      })
    );

    if (idxCtl !== -1) {
      const ctl = Number(r[idxCtl]);
      const atl = idxAtl !== -1 ? Number(r[idxAtl]) || 0 : 0;
      if (Number.isFinite(ctl) && ctl > 0) {
        wellnessMap.set(rawDate, { id: rawDate, ctl, atl });
      }
    }
  }

  if (activities.length === 0) {
    throw new Error('V CSV souboru nebyly nalezeny žádné platné tréninky.');
  }

  return {
    activities,
    wellness: [...wellnessMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}
