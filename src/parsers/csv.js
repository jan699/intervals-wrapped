/**
 * Robust RFC-4180 CSV parser + Intervals.icu column normalizer.
 * Supports both official Intervals.icu `activities.csv` exports (snake_case)
 * and Activities Table exports (human-readable headers).
 */

function detectDelimiter(headerLine) {
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semicolons++;
    }
  }
  return semicolons > commas ? ';' : ',';
}

export function parseCsvRows(text) {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  const firstNewline = clean.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? clean : clean.slice(0, firstNewline);
  const delimiter = detectDelimiter(firstLine);

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function normalizeHeader(h) {
  return h
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function parseNumber(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  if (!s || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'nan') return null;
  // Strip units like "km", "m", "W", "bpm", "kcal"
  const cleaned = s.replace(/\s*(km|m|w|bpm|kcal|kj|tss|%)$/i, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseDurationSeconds(val) {
  if (val === undefined || val === null) return 0;
  const s = String(val).trim();
  if (!s) return 0;

  // Format HH:MM:SS or MM:SS
  if (s.includes(':')) {
    const parts = s.split(':').map((p) => Number(p));
    if (parts.every((p) => Number.isFinite(p))) {
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
    }
  }

  // Format like "1h 23m" or "45m 12s"
  const hmMatch = s.match(/(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?/i);
  if (hmMatch && (hmMatch[1] || hmMatch[2] || hmMatch[3])) {
    const h = Number(hmMatch[1] || 0);
    const m = Number(hmMatch[2] || 0);
    const sec = Number(hmMatch[3] || 0);
    return h * 3600 + m * 60 + sec;
  }

  const num = parseNumber(s);
  return num && num > 0 ? num : 0;
}

function parseDistanceMeters(val, headerName) {
  if (val === undefined || val === null) return 0;
  const s = String(val).trim();
  if (!s) return 0;
  const hasKmUnit = /km$/i.test(s) || /_km$/.test(headerName);
  const num = parseNumber(s);
  if (num === null || num <= 0) return 0;
  if (hasKmUnit) return num * 1000;
  // Intervals.icu `distance` column is in meters; if column is named `distance_km`, converted above.
  return num;
}

function pickField(obj, keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== '') {
      return { value: obj[k], key: k };
    }
  }
  return { value: undefined, key: '' };
}

export function parseIntervalsCsv(csvText) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSV soubor neobsahuje žádná data aktivit (chybí hlavička nebo řádky).');
  }

  const headers = rows[0].map(normalizeHeader);
  const activities = [];

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    const record = {};
    for (let j = 0; j < headers.length; j++) {
      record[headers[j]] = cells[j] !== undefined ? cells[j].trim() : '';
    }

    const datePick = pickField(record, [
      'start_date_local',
      'start_date',
      'date',
      'activity_date',
      'start',
    ]);
    if (!datePick.value) continue;

    // Normalize date string to ISO-like YYYY-MM-DDTHH:MM:SS
    let startDateLocal = datePick.value;
    if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(startDateLocal)) {
      startDateLocal = startDateLocal.replace(' ', 'T');
    }
    const parsedDate = new Date(startDateLocal);
    if (Number.isNaN(parsedDate.getTime())) continue;

    const typePick = pickField(record, ['type', 'activity_type', 'sport', 'sport_type']);
    const namePick = pickField(record, ['name', 'title', 'activity_name']);
    const movingPick = pickField(record, [
      'moving_time',
      'moving_time_secs',
      'duration',
      'time',
      'elapsed_time',
    ]);
    const elapsedPick = pickField(record, ['elapsed_time', 'total_time', 'moving_time']);
    const distPick = pickField(record, ['distance', 'distance_m', 'distance_km']);
    const elevPick = pickField(record, [
      'total_elevation_gain',
      'elevation_gain',
      'elevation',
      'climbing',
      'gain',
    ]);
    const loadPick = pickField(record, [
      'icu_training_load',
      'training_load',
      'load',
      'tss',
      'trimp',
    ]);
    const intensityPick = pickField(record, ['icu_intensity', 'intensity', 'if']);
    const avgHrPick = pickField(record, ['average_heartrate', 'avg_hr', 'average_hr', 'hr']);
    const maxHrPick = pickField(record, ['max_heartrate', 'max_hr']);
    const avgWattsPick = pickField(record, [
      'icu_average_watts',
      'average_watts',
      'avg_watts',
      'avg_power',
      'power',
    ]);
    const npPick = pickField(record, [
      'icu_weighted_avg_watts',
      'weighted_average_watts',
      'normalized_power',
      'np',
    ]);
    const ftpPick = pickField(record, ['icu_ftp', 'ftp', 'eftp']);
    const calPick = pickField(record, ['calories', 'kcal']);
    const ctlPick = pickField(record, ['icu_ctl', 'ctl', 'fitness']);
    const atlPick = pickField(record, ['icu_atl', 'atl', 'fatigue']);
    const trainerPick = pickField(record, ['trainer', 'indoor']);
    const idPick = pickField(record, ['id', 'activity_id']);

    const movingTime = parseDurationSeconds(movingPick.value);
    const elapsedTime = parseDurationSeconds(elapsedPick.value) || movingTime;
    const distance = parseDistanceMeters(distPick.value, distPick.key);
    const elevation = parseNumber(elevPick.value) || 0;

    if (movingTime <= 0 && distance <= 0) continue;

    activities.push({
      id: idPick.value || `csv-${i}`,
      start_date_local: startDateLocal,
      type: typePick.value || 'Workout',
      name: namePick.value || typePick.value || 'Trénink',
      moving_time: movingTime,
      elapsed_time: elapsedTime,
      distance,
      total_elevation_gain: elevation,
      icu_training_load: parseNumber(loadPick.value) || 0,
      icu_intensity: parseNumber(intensityPick.value),
      average_heartrate: parseNumber(avgHrPick.value),
      max_heartrate: parseNumber(maxHrPick.value),
      icu_average_watts: parseNumber(avgWattsPick.value),
      icu_weighted_avg_watts: parseNumber(npPick.value),
      icu_ftp: parseNumber(ftpPick.value),
      calories: parseNumber(calPick.value) || 0,
      icu_ctl: parseNumber(ctlPick.value),
      icu_atl: parseNumber(atlPick.value),
      trainer: String(trainerPick.value || '').toLowerCase() === 'true',
      source: 'CSV',
    });
  }

  if (activities.length === 0) {
    throw new Error(
      'V CSV souboru nebyly rozpoznány žádné platné aktivity. Ujisti se, že jde o export z Intervals.icu (Aktivity → Možnosti → Stáhnout CSV).'
    );
  }

  // Also synthesize wellness points if CSV contained icu_ctl / icu_atl
  const wellnessByDay = new Map();
  for (const act of activities) {
    if (act.icu_ctl !== null || act.icu_atl !== null) {
      const day = act.start_date_local.slice(0, 10);
      wellnessByDay.set(day, {
        id: day,
        ctl: act.icu_ctl ?? 0,
        atl: act.icu_atl ?? 0,
      });
    }
  }

  return {
    activities,
    wellness: Array.from(wellnessByDay.values()).sort((a, b) => a.id.localeCompare(b.id)),
  };
}
