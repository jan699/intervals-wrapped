import { classifySportLayer, formatIsoDate } from './analytics.js';

const EARTH_RADIUS_M = 6371000;

export function isValidLatLon(lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(Math.abs(lat) < 0.0001 && Math.abs(lon) < 0.0001)
  );
}

/**
 * Normalizes an array of [lat, lon] pairs, filtering invalid/null coordinates.
 */
export function sanitizeLatLngs(rawPoints) {
  if (!Array.isArray(rawPoints)) return [];
  const out = [];
  for (const pt of rawPoints) {
    if (!pt) continue;
    let lat;
    let lon;
    if (Array.isArray(pt) && pt.length >= 2) {
      lat = Number(pt[0]);
      lon = Number(pt[1]);
    } else if (typeof pt === 'object') {
      lat = Number(pt.lat ?? pt.latitude);
      lon = Number(pt.lon ?? pt.lng ?? pt.longitude);
    }
    if (isValidLatLon(lat, lon)) {
      out.push([lat, lon]);
    }
  }
  return out;
}

/**
 * Haversine distance between two [lat, lon] points in meters.
 */
export function haversineMeters(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computeTrackDistanceMeters(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const seg = haversineMeters(points[i - 1], points[i]);
    // Ignore obvious GPS teleports > 2 km between consecutive points
    if (seg < 2000) total += seg;
  }
  return Math.round(total);
}

export function computeTrackBounds(points) {
  if (!Array.isArray(points) || points.length === 0) return null;
  let minLat = Infinity;
  let minLon = Infinity;
  let maxLat = -Infinity;
  let maxLon = -Infinity;
  for (const [lat, lon] of points) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  return [
    Math.round(minLat * 1e5) / 1e5,
    Math.round(minLon * 1e5) / 1e5,
    Math.round(maxLat * 1e5) / 1e5,
    Math.round(maxLon * 1e5) / 1e5,
  ];
}

function perpendicularDistanceSq(pt, lineStart, lineEnd) {
  const x = pt[1];
  const y = pt[0];
  let x1 = lineStart[1];
  let y1 = lineStart[0];
  const x2 = lineEnd[1];
  const y2 = lineEnd[0];
  let dx = x2 - x1;
  let dy = y2 - y1;
  if (dx !== 0 || dy !== 0) {
    const t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x1 = x2;
      y1 = y2;
    } else if (t > 0) {
      x1 += dx * t;
      y1 += dy * t;
    }
  }
  dx = x - x1;
  dy = y - y1;
  return dx * dx + dy * dy;
}

function douglasPeucker(points, sqTolerance) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop();
    let maxSqDist = 0;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const sqDist = perpendicularDistanceSq(points[i], points[first], points[last]);
      if (sqDist > maxSqDist) {
        maxSqDist = sqDist;
        index = i;
      }
    }
    if (maxSqDist > sqTolerance && index !== -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }

  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

/**
 * Simplifies a GPS track using Douglas-Peucker and caps point count for compact storage.
 */
export function simplifyTrack(rawPoints, { toleranceDeg = 0.00018, maxPoints = 110 } = {}) {
  const clean = sanitizeLatLngs(rawPoints);
  if (clean.length <= 2) return clean;

  // Pre-stride very large FIT/GPX tracks (>2000 pts) to keep simplification instant
  let working = clean;
  if (working.length > 2000) {
    const step = Math.ceil(working.length / 1500);
    const strided = [];
    for (let i = 0; i < working.length; i += step) {
      strided.push(working[i]);
    }
    if (strided[strided.length - 1] !== working[working.length - 1]) {
      strided.push(working[working.length - 1]);
    }
    working = strided;
  }

  let tol = toleranceDeg;
  let simplified = douglasPeucker(working, tol * tol);
  let guard = 0;
  while (simplified.length > maxPoints && guard < 8) {
    tol *= 1.65;
    simplified = douglasPeucker(simplified, tol * tol);
    guard += 1;
  }

  // Hard cap fallback if track is an extreme zig-zag
  if (simplified.length > maxPoints) {
    const step = (simplified.length - 1) / (maxPoints - 1);
    const capped = [];
    for (let i = 0; i < maxPoints; i += 1) {
      capped.push(simplified[Math.round(i * step)]);
    }
    simplified = capped;
  }

  return simplified;
}

function encodeSignedNumber(num) {
  let sgnNum = num < 0 ? ~(num << 1) : num << 1;
  let encoded = '';
  while (sgnNum >= 0x20) {
    encoded += String.fromCharCode((0x20 | (sgnNum & 0x1f)) + 63);
    sgnNum >>= 5;
  }
  encoded += String.fromCharCode(sgnNum + 63);
  return encoded;
}

/**
 * Encodes [[lat, lon], ...] into standard Google Encoded Polyline (1e5 precision).
 */
export function encodePolyline(points) {
  if (!Array.isArray(points) || points.length === 0) return '';
  let lastLat = 0;
  let lastLon = 0;
  let out = '';
  for (const [lat, lon] of points) {
    const iLat = Math.round(lat * 1e5);
    const iLon = Math.round(lon * 1e5);
    out += encodeSignedNumber(iLat - lastLat);
    out += encodeSignedNumber(iLon - lastLon);
    lastLat = iLat;
    lastLon = iLon;
  }
  return out;
}

/**
 * Decodes Google Encoded Polyline string back into [[lat, lon], ...].
 */
export function decodePolyline(str) {
  if (!str || typeof str !== 'string') return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < str.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < str.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < str.length);
    const dLon = result & 1 ? ~(result >> 1) : result >> 1;
    lon += dLon;

    points.push([lat / 1e5, lon / 1e5]);
  }
  return points;
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/**
 * Parses a GPX 1.0/1.1 XML document into a compact normalized activity record with encoded polyline.
 */
export function parseGpxXml(xmlText, fallbackName = 'GPX trénink') {
  const xml = String(xmlText || '');
  if (!xml.includes('<trkpt') && !xml.includes('<rtept')) {
    throw new Error('GPX soubor neobsahuje žádné GPS body (<trkpt>).');
  }

  const nameMatch = xml.match(/<trk[\s\S]*?<name>([\s\S]*?)<\/name>/i) || xml.match(/<name>([\s\S]*?)<\/name>/i);
  const typeMatch = xml.match(/<type>([\s\S]*?)<\/type>/i);
  const rawName = decodeXmlEntities(nameMatch ? nameMatch[1] : fallbackName.replace(/\.gpx$/i, '')) || 'GPX trénink';
  const rawType = decodeXmlEntities(typeMatch ? typeMatch[1] : '') || 'Workout';

  const points = [];
  let firstTime = null;
  let lastTime = null;

  const ptRegex = /<(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:trkpt|rtept)>)/gi;
  let match;
  while ((match = ptRegex.exec(xml)) !== null) {
    const attrs = match[1] || '';
    const inner = match[2] || '';
    const latM = attrs.match(/\blat=["']([^"']+)["']/i);
    const lonM = attrs.match(/\blon=["']([^"']+)["']/i);
    if (!latM || !lonM) continue;
    const lat = Number(latM[1]);
    const lon = Number(lonM[1]);
    if (!isValidLatLon(lat, lon)) continue;
    points.push([lat, lon]);

    if (inner) {
      const timeM = inner.match(/<time>([^<]+)<\/time>/i);
      if (timeM) {
        const ts = timeM[1].trim();
        if (!firstTime) firstTime = ts;
        lastTime = ts;
      }
    }
  }

  if (points.length < 2) {
    throw new Error('GPX soubor nemá dostatek platných GPS souřadnic.');
  }

  // Fallback to metadata <time> if trackpoints lacked timestamps
  if (!firstTime) {
    const metaTime = xml.match(/<time>([^<]+)<\/time>/i);
    if (metaTime) firstTime = metaTime[1].trim();
  }

  const dateMatch = firstTime ? firstTime.match(/^(\d{4}-\d{2}-\d{2})/) : null;
  const date = dateMatch ? dateMatch[1] : formatIsoDate(new Date());
  const startDateLocal =
    firstTime && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(firstTime) ? firstTime.slice(0, 19) : null;

  let movingTime = 0;
  if (firstTime && lastTime) {
    const ms = Date.parse(lastTime) - Date.parse(firstTime);
    if (Number.isFinite(ms) && ms > 0 && ms < 48 * 3600 * 1000) {
      movingTime = Math.round(ms / 1000);
    }
  }

  const distance = computeTrackDistanceMeters(points);
  const simplified = simplifyTrack(points);
  const polyline = encodePolyline(simplified);
  const bounds = computeTrackBounds(simplified);
  const layer = classifySportLayer(rawType, rawName, '');
  const estimatedLoad = movingTime > 0 ? Math.round((movingTime / 3600) * 55) : Math.round((distance / 1000) * 4);

  return {
    id: `gpx-${date}-${distance}-${Math.random().toString(36).slice(2, 7)}`,
    date,
    ...(startDateLocal ? { start_date_local: startDateLocal } : {}),
    type: rawType,
    name: rawName.slice(0, 120),
    description: 'Nahráno z GPX souboru',
    layer,
    moving_time: movingTime || Math.max(600, Math.round(distance / 3)),
    distance,
    icu_training_load: estimatedLoad,
    average_heartrate: 0,
    polyline,
    bounds,
    gpsChecked: true,
    gpsSource: 'gpx',
  };
}
