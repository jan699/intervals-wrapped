import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import {
  buildRaceSnapshot,
  classifySportLayer,
  getPeriodRange,
  METRICS,
  SPORT_LAYERS,
} from './analytics.js';
import { timingSafeEqualStr } from './crypto.js';
import { createFirebasePersistenceFromEnv } from './firebase.js';
import { parseGpxXml } from './gpx.js';
import {
  fetchActivityMapFromIntervals,
  fetchFollowedAthletes,
  isGpsCandidateActivity,
  markDecisionDoneInIntervals,
  parseIntervalsCsv,
  postActivityMessageInIntervals,
  syncAthleteFromIntervals,
  syncRoomGpsRoundRobin,
} from './intervals.js';
import {
  SECURITY_HEADERS,
  createRateLimiter,
  getClientIp,
  isValidTileCoord,
} from './security.js';
import { ArenaStore } from './store.js';

const MAPY_ALLOWED_MAPSETS = new Set(['basic', 'outdoor', 'winter', 'aerial']);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.svg']);
const MIN_COMPRESS_BYTES = 1024;
const staticCache = new Map();
const MAX_STATIC_CACHE_ENTRIES = 64;

function selectEncoding(req) {
  const accept = String(req?.headers?.['accept-encoding'] || '').toLowerCase();
  if (/\bbr\b/.test(accept)) return 'br';
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return null;
}

function compressBuffer(buf, encoding) {
  if (!encoding || buf.length < MIN_COMPRESS_BYTES) return { body: buf, encoding: null };
  if (encoding === 'br') {
    return {
      body: zlib.brotliCompressSync(buf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      }),
      encoding: 'br',
    };
  }
  if (encoding === 'gzip') {
    return {
      body: zlib.gzipSync(buf, { level: 6 }),
      encoding: 'gzip',
    };
  }
  return { body: buf, encoding: null };
}

function computeWeakEtag(buf) {
  const digest = crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 16);
  return `W/"${digest}"`;
}

function etagMatches(ifNoneMatchHeader, etag) {
  if (!ifNoneMatchHeader || !etag) return false;
  const cleanTarget = etag.replace(/^W\//, '');
  return String(ifNoneMatchHeader)
    .split(',')
    .some((part) => {
      const trimmed = part.trim();
      return trimmed === '*' || trimmed === etag || trimmed.replace(/^W\//, '') === cleanTarget;
    });
}

function sendJson(res, status, data, extraHeaders = {}) {
  const req = res._req;
  const rawBuf = Buffer.from(JSON.stringify(data), 'utf8');
  const isCacheableGet = req?.method === 'GET' && status === 200;

  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': isCacheableGet ? 'private, no-cache' : 'no-store',
    Vary: 'Accept-Encoding',
    ...extraHeaders,
  };

  if (isCacheableGet) {
    const etag = computeWeakEtag(rawBuf);
    headers.ETag = etag;
    if (etagMatches(req.headers?.['if-none-match'], etag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
  }

  const { body, encoding } = compressBuffer(rawBuf, selectEncoding(req));
  if (encoding) {
    headers['Content-Encoding'] = encoding;
  }
  headers['Content-Length'] = String(body.length);
  res.writeHead(status, headers);
  res.end(body);
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let rejected = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > maxBytes) {
        rejected = true;
        const limitLabel =
          maxBytes >= 1024 * 1024
            ? `${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB`
            : `${Math.round(maxBytes / 1024)} KB`;
        const err = new Error(`Požadavek je příliš velký (max ${limitLabel}).`);
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected) return;
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Neplatný JSON v těle požadavku.'));
      }
    });
    req.on('error', (err) => {
      if (!rejected) reject(err);
    });
  });
}

async function mapWithConcurrency(items, concurrency, fn) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await fn(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
}

function serveStaticFile(reqPath, res) {
  const req = res._req;
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(reqPath === '/' ? '/index.html' : reqPath);
  } catch {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad Request');
    return;
  }

  const resolved = path.resolve(PUBLIC_DIR, `.${decodedPath}`);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stat) => {
    const useFallback = Boolean(err || !stat.isFile());
    const fileToServe = useFallback ? path.join(PUBLIC_DIR, 'index.html') : resolved;
    const sendWithStat = (targetStat) => {
      const ext = path.extname(fileToServe).toLowerCase();
      const base = path.basename(fileToServe).toLowerCase();
      const noCache = ext === '.html' || ext === '.webmanifest' || base === 'sw.js';
      const etag = `W/"${targetStat.size.toString(36)}-${Math.floor(targetStat.mtimeMs).toString(36)}"`;
      const cacheControl = noCache ? 'no-cache' : 'public, max-age=3600';

      if (etagMatches(req?.headers?.['if-none-match'], etag)) {
        res.writeHead(304, {
          ...SECURITY_HEADERS,
          ETag: etag,
          'Cache-Control': cacheControl,
          Vary: 'Accept-Encoding',
        });
        res.end();
        return;
      }

      const encoding = COMPRESSIBLE_EXTS.has(ext) ? selectEncoding(req) : null;
      const cacheKey = `${fileToServe}|${etag}|${encoding || 'raw'}`;
      const cached = staticCache.get(cacheKey);
      if (cached) {
        const headers = {
          ...SECURITY_HEADERS,
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': cacheControl,
          ETag: etag,
          Vary: 'Accept-Encoding',
          'Content-Length': String(cached.body.length),
        };
        if (cached.encoding) headers['Content-Encoding'] = cached.encoding;
        res.writeHead(200, headers);
        res.end(cached.body);
        return;
      }

      fs.readFile(fileToServe, (readErr, rawBuf) => {
        if (readErr) {
          res.writeHead(404, SECURITY_HEADERS);
          res.end('Not Found');
          return;
        }
        const compressed = compressBuffer(rawBuf, encoding);
        if (staticCache.size >= MAX_STATIC_CACHE_ENTRIES) {
          const oldestKey = staticCache.keys().next().value;
          if (oldestKey) staticCache.delete(oldestKey);
        }
        staticCache.set(cacheKey, compressed);

        const headers = {
          ...SECURITY_HEADERS,
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': cacheControl,
          ETag: etag,
          Vary: 'Accept-Encoding',
          'Content-Length': String(compressed.body.length),
        };
        if (compressed.encoding) headers['Content-Encoding'] = compressed.encoding;
        res.writeHead(200, headers);
        res.end(compressed.body);
      });
    };

    if (useFallback) {
      fs.stat(fileToServe, (fbErr, fbStat) => {
        if (fbErr || !fbStat.isFile()) {
          res.writeHead(404, SECURITY_HEADERS);
          res.end('Not Found');
          return;
        }
        sendWithStat(fbStat);
      });
    } else {
      sendWithStat(stat);
    }
  });
}

export function createArenaServer({
  dataDir,
  syncFn = syncAthleteFromIntervals,
  markDecisionFn = markDecisionDoneInIntervals,
  fetchFollowedFn = fetchFollowedAthletes,
  postMessageFn = postActivityMessageInIntervals,
  fetchMapFn = fetchActivityMapFromIntervals,
  remotePersistence = undefined,
  rateLimitEnabled = true,
  rateLimits = {},
} = {}) {
  const resolvedDataDir = dataDir || process.env.DATA_DIR || path.resolve(__dirname, '..', 'data');
  const remote =
    remotePersistence !== undefined ? remotePersistence : createFirebasePersistenceFromEnv();
  const store = new ArenaStore(resolvedDataDir, { remotePersistence: remote });

  const limiters = {
    adminVerify: createRateLimiter(rateLimits.adminVerify || { windowMs: 5 * 60_000, max: 10 }),
    roomLookup: createRateLimiter(rateLimits.roomLookup || { windowMs: 5 * 60_000, max: 30 }),
    createRoom: createRateLimiter(rateLimits.createRoom || { windowMs: 15 * 60_000, max: 10 }),
    heavySync: createRateLimiter(rateLimits.heavySync || { windowMs: 5 * 60_000, max: 40 }),
    mapTiles: createRateLimiter(rateLimits.mapTiles || { windowMs: 60_000, max: 300 }),
    generalApi: createRateLimiter(rateLimits.generalApi || { windowMs: 60_000, max: 180 }),
  };

  function enforceRateLimit(bucketName, req, res) {
    if (!rateLimitEnabled) return false;
    const limiter = limiters[bucketName];
    if (!limiter) return false;
    const result = limiter.check(getClientIp(req));
    if (!result.allowed) {
      sendJson(
        res,
        429,
        { error: 'Příliš mnoho požadavků. Zkus to prosím za chvíli.' },
        { 'Retry-After': String(result.retryAfterSec) }
      );
      return true;
    }
    return false;
  }

  // Kick off background hydration immediately on server boot
  store.init().catch((err) => {
    console.error('[Intervals Arena] Chyba při načítání Firebase RTDB:', err.message);
  });

  const server = http.createServer(async (req, res) => {
    res._req = req;
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    try {
      // Proxy Mapy.com raster tiles without exposing MAPY_API_KEY to the browser
      const mapyTileMatch = /^\/api\/maptiles\/mapy\/([a-z]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(pathname);
      if (method === 'GET' && mapyTileMatch) {
        if (enforceRateLimit('mapTiles', req, res)) return;
        const [, mapset, z, x, y] = mapyTileMatch;
        if (!MAPY_ALLOWED_MAPSETS.has(mapset)) {
          return sendJson(res, 400, { error: 'Nepodporovaná mapová vrstva Mapy.com.' });
        }
        if (!isValidTileCoord(Number(z), Number(x), Number(y))) {
          return sendJson(res, 400, { error: 'Neplatné souřadnice mapové dlaždice.' });
        }
        const apiKey = String(process.env.MAPY_API_KEY || '').trim();
        if (!apiKey) {
          return sendJson(res, 503, { error: 'MAPY_API_KEY není na serveru nastaven.' });
        }
        const upstreamUrl = `https://api.mapy.com/v1/maptiles/${mapset}/256/${z}/${x}/${y}?apikey=${encodeURIComponent(
          apiKey
        )}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
          const tileRes = await fetch(upstreamUrl, {
            headers: { 'User-Agent': 'IntervalsArena/1.0' },
            signal: controller.signal,
          });
          if (!tileRes.ok) {
            res.writeHead(tileRes.status === 404 ? 404 : 502, SECURITY_HEADERS);
            res.end();
            return;
          }
          const buf = Buffer.from(await tileRes.arrayBuffer());
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            'Content-Type': tileRes.headers.get('content-type') || 'image/png',
            'Cache-Control': 'public, max-age=604800, immutable',
            'Content-Length': String(buf.length),
          });
          res.end(buf);
          return;
        } finally {
          clearTimeout(timer);
        }
      }

      if (pathname.startsWith('/api/')) {
        if (enforceRateLimit('generalApi', req, res)) return;
        await store.init();
      }

      // Health & metadata
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          storage: store.storageMode,
          hasTeamApiKey: Boolean(process.env.INTERVALS_TEAM_API_KEY),
          hasMapyApiKey: Boolean(process.env.MAPY_API_KEY),
          layers: SPORT_LAYERS,
          metrics: METRICS,
        });
      }

      // List followed / coached athletes from Intervals.icu using 1 API key
      if (method === 'POST' && pathname === '/api/intervals/followed') {
        if (enforceRateLimit('heavySync', req, res)) return;
        const body = await readJsonBody(req);
        const apiKey = String(body.apiKey || process.env.INTERVALS_TEAM_API_KEY || '').trim();
        if (!apiKey) {
          return sendJson(res, 400, {
            error: 'Zadej svůj Intervals.icu API klíč (nebo nastav INTERVALS_TEAM_API_KEY na serveru).',
          });
        }
        const athletes = await fetchFollowedFn({ apiKey });
        return sendJson(res, 200, { athletes });
      }

      // List rooms (only demo room by default, plus private rooms explicitly requested via ?codes=...)
      if (method === 'GET' && pathname === '/api/rooms') {
        const rawCodes = url.searchParams.get('codes') || '';
        if (rawCodes && enforceRateLimit('roomLookup', req, res)) return;
        const allowedCodes = rawCodes
          ? rawCodes
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean)
              .slice(0, 10)
          : null;
        return sendJson(res, 200, { rooms: store.listRooms({ allowedCodes }) });
      }

      // Create a new room (optionally importing checked followed athletes via 1 team API key)
      if (method === 'POST' && pathname === '/api/rooms') {
        if (enforceRateLimit('createRoom', req, res)) return;
        const body = await readJsonBody(req);
        const requiredCreateSecret = String(process.env.ROOM_CREATE_SECRET || '').trim();
        if (requiredCreateSecret) {
          const suppliedSecret = String(
            req.headers['x-room-create-secret'] || body.roomCreateSecret || ''
          ).trim();
          if (!suppliedSecret || !timingSafeEqualStr(suppliedSecret, requiredCreateSecret)) {
            return sendJson(res, 403, {
              error: 'Zakládání nových místností vyžaduje platný klíč (ROOM_CREATE_SECRET).',
            });
          }
        }
        const teamApiKey = String(body.teamApiKey || process.env.INTERVALS_TEAM_API_KEY || '').trim();
        const selectedAthletes = Array.isArray(body.selectedAthletes) ? body.selectedAthletes : [];

        const { room, roomAdminToken } = store.createRoom({
          name: body.name,
          code: body.code,
          teamApiKey: teamApiKey || null,
          skipSave: selectedAthletes.length > 0 && Boolean(teamApiKey),
        });

        let importedCount = 0;
        const importErrors = [];
        if (selectedAthletes.length > 0 && teamApiKey) {
          const validItems = selectedAthletes
            .map((item) => ({
              item,
              athleteId: String(item?.athleteId || item?.id || '').trim(),
            }))
            .filter((entry) => Boolean(entry.athleteId));

          const fetched = await mapWithConcurrency(validItems, 4, async ({ item, athleteId }) => {
            try {
              const synced = await syncFn({ athleteId, apiKey: teamApiKey });
              return { ok: true, item, athleteId, synced };
            } catch (err) {
              return {
                ok: false,
                item,
                athleteId,
                error: err instanceof Error ? err.message : 'Nepodařilo se načíst.',
              };
            }
          });

          for (const entry of fetched) {
            if (!entry.ok) {
              importErrors.push({
                athleteId: entry.athleteId,
                name: entry.item?.name || entry.athleteId,
                error: entry.error,
              });
              continue;
            }
            const displayName =
              String(entry.item?.name || '').replace(/\s*\(já\)\s*$/i, '').trim() ||
              entry.synced.profileName ||
              entry.athleteId;
            store.upsertPlayer(room.code, {
              name: displayName,
              athleteId: entry.synced.athleteId,
              source: 'followed',
              activities: entry.synced.activities,
              wellness: entry.synced.wellness,
              events: entry.synced.events || [],
              omittedStravaCount: entry.synced.omittedStravaCount,
              skipSave: true,
            });
            importedCount += 1;
          }
          store.save({ roomCode: room.code });
        }

        await store.flush();
        return sendJson(res, 201, {
          room: {
            code: room.code,
            name: room.name,
            createdAt: room.createdAt,
            isDemo: false,
            hasTeamApiKey: Boolean(room.encryptedTeamApiKey || process.env.INTERVALS_TEAM_API_KEY),
            hasAdminToken: store.hasRoomAdminToken(room),
            playerCount: room.players.length,
          },
          roomAdminToken,
          importedCount,
          importErrors,
        });
      }

      // Match /api/rooms/:code/...
      const roomMatch = /^\/api\/rooms\/([^/]+)(?:\/(.*))?$/.exec(pathname);
      if (roomMatch) {
        const roomCode = decodeURIComponent(roomMatch[1]);
        const subRoute = roomMatch[2] || '';

        // DELETE /api/rooms/:code (permanently delete a non-demo room - admin only)
        if (method === 'DELETE' && subRoute === '') {
          const roomAdminToken = req.headers['x-room-admin-token'] || '';
          const deletedCode = store.deleteRoom(roomCode, String(roomAdminToken));
          await store.flush();
          return sendJson(res, 200, { ok: true, deletedCode });
        }

        // POST /api/rooms/:code/admin/verify (verify admin via roomAdminToken or team API key)
        if (method === 'POST' && subRoute === 'admin/verify') {
          if (enforceRateLimit('adminVerify', req, res)) return;
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }
          const body = await readJsonBody(req);
          const headerToken = String(req.headers['x-room-admin-token'] || body.roomAdminToken || '').trim();
          if (headerToken && store.isRoomAdmin(room, headerToken)) {
            return sendJson(res, 200, { ok: true, isAdmin: true, roomAdminToken: headerToken });
          }
          const verifiedToken = store.verifyRoomAdminByApiKey(roomCode, body.apiKey);
          await store.flush();
          return sendJson(res, 200, { ok: true, isAdmin: true, roomAdminToken: verifiedToken });
        }

        // POST /api/rooms/:code/admin/followed (admin lists followed athletes with inRoom status)
        if (method === 'POST' && subRoute === 'admin/followed') {
          if (enforceRateLimit('heavySync', req, res)) return;
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }
          const roomAdminToken = String(req.headers['x-room-admin-token'] || '');
          if (!store.isRoomAdmin(room, roomAdminToken)) {
            return sendJson(res, 403, { error: 'Tato akce je dostupná pouze pro správce místnosti.' });
          }
          const body = await readJsonBody(req);
          const apiKey = String(body.apiKey || store.getRoomTeamApiKey(room) || '').trim();
          if (!apiKey) {
            return sendJson(res, 400, {
              error: 'Místnost nemá uložený týmový API klíč. Zadej svůj Intervals.icu API klíč.',
            });
          }
          const followed = await fetchFollowedFn({ apiKey });
          const existingByAthleteId = new Map(
            (room.players || [])
              .filter((p) => p.athleteId)
              .map((p) => [String(p.athleteId), p])
          );
          const athletes = followed.map((a) => {
            const existing = existingByAthleteId.get(String(a.athleteId));
            return {
              ...a,
              inRoom: Boolean(existing),
              hidden: Boolean(existing?.hidden),
              playerId: existing?.id || null,
            };
          });
          return sendJson(res, 200, { athletes });
        }

        // POST /api/rooms/:code/admin/players (admin adds followed athletes to existing room)
        if (method === 'POST' && subRoute === 'admin/players') {
          if (enforceRateLimit('heavySync', req, res)) return;
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }
          const roomAdminToken = String(req.headers['x-room-admin-token'] || '');
          if (!store.isRoomAdmin(room, roomAdminToken)) {
            return sendJson(res, 403, { error: 'Přidávat hráče přes týmové API může pouze správce místnosti.' });
          }
          const body = await readJsonBody(req);
          const selectedAthletes = Array.isArray(body.selectedAthletes) ? body.selectedAthletes : [];
          if (selectedAthletes.length === 0) {
            return sendJson(res, 400, { error: 'Vyber alespoň jednoho hráče k přidání.' });
          }
          const providedKey = String(body.apiKey || '').trim();
          const apiKey = providedKey || store.getRoomTeamApiKey(room);
          if (!apiKey) {
            return sendJson(res, 400, { error: 'Chybí týmový API klíč pro načtení hráčů z Intervals.icu.' });
          }
          if (providedKey && !room.encryptedTeamApiKey) {
            store.setRoomTeamApiKey(room.code, providedKey);
          }

          let importedCount = 0;
          const importErrors = [];
          const validItems = selectedAthletes
            .map((item) => ({
              item,
              athleteId: String(item?.athleteId || item?.id || '').trim(),
            }))
            .filter((entry) => Boolean(entry.athleteId));

          const fetched = await mapWithConcurrency(validItems, 4, async ({ item, athleteId }) => {
            try {
              const synced = await syncFn({ athleteId, apiKey });
              return { ok: true, item, athleteId, synced };
            } catch (err) {
              return {
                ok: false,
                item,
                athleteId,
                error: err instanceof Error ? err.message : 'Nepodařilo se načíst.',
              };
            }
          });

          for (const entry of fetched) {
            if (!entry.ok) {
              importErrors.push({
                athleteId: entry.athleteId,
                name: entry.item?.name || entry.athleteId,
                error: entry.error,
              });
              continue;
            }
            const displayName =
              String(entry.item?.name || '').replace(/\s*\(já\)\s*$/i, '').trim() ||
              entry.synced.profileName ||
              entry.athleteId;
            store.upsertPlayer(room.code, {
              name: displayName,
              athleteId: entry.synced.athleteId,
              source: 'followed',
              activities: entry.synced.activities,
              wellness: entry.synced.wellness,
              events: entry.synced.events || [],
              omittedStravaCount: entry.synced.omittedStravaCount,
              skipSave: true,
            });
            importedCount += 1;
          }
          if (importedCount > 0) {
            store.save({ roomCode: room.code });
          }
          await store.flush();
          return sendJson(res, 200, { ok: true, importedCount, importErrors });
        }

        // GET /api/rooms/:code/race?layer=water&metric=load&period=30d
        if (method === 'GET' && (subRoute === '' || subRoute === 'race')) {
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }
          const snapshot = buildRaceSnapshot(room, {
            layer: url.searchParams.get('layer') || 'water',
            metric: url.searchParams.get('metric') || 'load',
            period: url.searchParams.get('period') || '30d',
          });
          return sendJson(res, 200, snapshot);
        }

        // POST /api/rooms/:code/join (Intervals.icu API or CSV)
        if (method === 'POST' && subRoute === 'join') {
          if (enforceRateLimit('heavySync', req, res)) return;
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }

          const body = await readJsonBody(req, 2 * 1024 * 1024);
          const mode = body.mode === 'csv' ? 'csv' : 'api';

          if (mode === 'csv') {
            const parsed = parseIntervalsCsv(body.csvText);
            const { player, playerToken } = store.upsertPlayer(room.code, {
              name: body.name,
              capNumber: body.capNumber,
              color: body.color,
              source: 'csv',
              playerToken: body.playerToken,
              activities: parsed.activities,
              wellness: parsed.wellness,
            });
            await store.flush();
            return sendJson(res, 201, {
              player: {
                id: player.id,
                name: player.name,
                capNumber: player.capNumber,
                color: player.color,
                activityCount: player.activities.length,
                omittedStravaCount: 0,
              },
              playerToken,
            });
          }

          // Intervals.icu API mode
          const synced = await syncFn({
            athleteId: body.athleteId,
            apiKey: body.apiKey,
          });

          const displayName = String(body.name || '').trim() || synced.profileName || 'Kanoepolista';
          const { player, playerToken } = store.upsertPlayer(room.code, {
            name: displayName,
            capNumber: body.capNumber,
            color: body.color,
            athleteId: synced.athleteId,
            apiKey: body.apiKey,
            source: 'api',
            playerToken: body.playerToken,
            activities: synced.activities,
            wellness: synced.wellness,
            events: synced.events || [],
            omittedStravaCount: synced.omittedStravaCount,
          });
          await store.flush();

          return sendJson(res, 201, {
            player: {
              id: player.id,
              name: player.name,
              capNumber: player.capNumber,
              color: player.color,
              activityCount: player.activities.length,
              omittedStravaCount: player.omittedStravaCount,
            },
            playerToken,
          });
        }

        // POST /api/rooms/:code/sync (refresh all or a batch of API & followed players in room)
        if (method === 'POST' && subRoute === 'sync') {
          if (enforceRateLimit('heavySync', req, res)) return;
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }

          const body = await readJsonBody(req).catch(() => ({}));
          const requestedIds =
            Array.isArray(body?.playerIds) && body.playerIds.length > 0
              ? new Set(body.playerIds.map((id) => String(id)))
              : null;
          const skipGpsPrefetch = Boolean(body?.skipGpsPrefetch);

          const roomTeamKey = store.getRoomTeamApiKey(room);
          const syncTargets = [];
          for (const player of room.players) {
            if (player.hidden) continue;
            if (requestedIds && !requestedIds.has(String(player.id))) continue;
            const personalKey =
              player.source === 'api' && player.encryptedApiKey ? store.getPlayerApiKey(player) : null;
            const keyToUse = personalKey || (player.source === 'followed' ? roomTeamKey : null);
            if (!keyToUse) continue;
            syncTargets.push({ player, keyToUse });
          }

          const syncedBatch = await mapWithConcurrency(syncTargets, 4, async ({ player, keyToUse }) => {
            try {
              const synced = await syncFn({
                athleteId: player.athleteId || '0',
                apiKey: keyToUse,
              });
              return { ok: true, player, synced };
            } catch (err) {
              return {
                ok: false,
                player,
                error: err instanceof Error ? err.message : 'Synchronizace selhala.',
              };
            }
          });

          const results = [];
          let anyUpdated = false;
          for (const item of syncedBatch) {
            if (!item.ok) {
              results.push({
                id: item.player.id,
                name: item.player.name,
                status: 'error',
                error: item.error,
              });
              continue;
            }
            const { player, synced } = item;
            store.updatePlayerSyncData(room.code, player.id, synced, { skipSave: true });
            anyUpdated = true;
            const evList = Array.isArray(synced.events) ? synced.events : [];
            const decCount = evList.filter((e) =>
              /rozhodov/.test(
                String(e.name || '')
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                  .toLowerCase()
              )
            ).length;
            results.push({
              id: player.id,
              name: player.name,
              status: 'ok',
              count: synced.activities.length,
              eventsCount: evList.length,
              decisionsCount: decCount,
            });
          }

          // Auto pre-fetch GPS for up to 8 newest outdoor workouts (last 30d) so new trainings appear on Map automatically
          let gpsPrefetch = { checkedCount: 0, withGpsCount: 0 };
          if (!skipGpsPrefetch) {
            const { oldest: recentOldest, newest: recentNewest } = getPeriodRange('30d');
            const gpsEntries = [];
            for (const player of room.players) {
              if (player.hidden || player.isDemo) continue;
              const personalKey =
                player.source === 'api' && player.encryptedApiKey ? store.getPlayerApiKey(player) : null;
              const keyToUse = personalKey || (player.source === 'followed' ? roomTeamKey : null) || roomTeamKey;
              if (!keyToUse) continue;
              gpsEntries.push({ activities: player.activities || [], apiKey: keyToUse });
            }
            if (gpsEntries.length > 0) {
              gpsPrefetch = await syncRoomGpsRoundRobin({
                playerEntries: gpsEntries,
                maxBatch: 8,
                oldest: recentOldest,
                newest: recentNewest,
                layer: 'all',
                fetchMapFn,
              }).catch(() => ({ checkedCount: 0, withGpsCount: 0 }));
            }
          }

          if (anyUpdated || gpsPrefetch.checkedCount > 0) {
            store.save({ roomCode: room.code });
          }
          await store.flush();

          const okResults = results.filter((r) => r.status === 'ok');
          return sendJson(res, 200, {
            syncedCount: okResults.length,
            totalActivities: okResults.reduce((s, r) => s + (r.count || 0), 0),
            totalEvents: okResults.reduce((s, r) => s + (r.eventsCount || 0), 0),
            totalDecisions: okResults.reduce((s, r) => s + (r.decisionsCount || 0), 0),
            gpsTracksFetched: gpsPrefetch.withGpsCount || 0,
            results,
          });
        }

        // POST /api/rooms/:code/decisions/answer (submit A/B answer + optional Mark done or comment in Intervals.icu)
        if (method === 'POST' && subRoute === 'decisions/answer') {
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }

          const body = await readJsonBody(req);
          const token = String(req.headers['x-player-token'] || body.playerToken || '');
          const player = room.players.find((p) => p.id === body.playerId);
          if (!player) {
            return sendJson(res, 404, { error: 'Hráč nebyl v místnosti nalezen.' });
          }
          const isPersonalApi = player.source === 'api' && store.isPlayerTokenValid(player, token);
          if (!player.isDemo && !isPersonalApi) {
            return sendJson(res, 403, {
              error:
                'Zapisovat odpovědi do Intervals.icu lze jen po přihlášení vlastním API klíčem. Vyplň odpověď přímo v Intervals.icu (Mark done) a klikni na Synchronizovat.',
            });
          }

          let syncedToIntervals = false;
          let intervalsSyncError = null;
          let createdActivityId = null;

          const personalKey =
            isPersonalApi && player.encryptedApiKey ? store.getPlayerApiKey(player) : null;

          if (body.syncToIntervals !== false && personalKey) {
            try {
              const eventMeta = body.eventMeta || { name: 'Rozhodování' };
              const resMark = await markDecisionFn({
                athleteId: player.athleteId || '0',
                apiKey: personalKey,
                event: eventMeta,
                choice: body.choice,
                reason: body.reason,
              });
              syncedToIntervals = true;
              createdActivityId = resMark?.activityId || null;
            } catch (err) {
              intervalsSyncError = err instanceof Error ? err.message : 'Zápis do Intervals.icu se nezdařil.';
            }
          }

          const answer = store.saveDecisionAnswer(room.code, {
            decisionKey: String(body.decisionKey || ''),
            playerId: player.id,
            playerToken: token,
            choice: body.choice,
            reason: body.reason,
            syncedToIntervals,
            eventMeta: body.eventMeta || null,
            createdActivityId,
          });
          await store.flush();

          return sendJson(res, 200, {
            ok: true,
            answer,
            syncedToIntervals,
            intervalsSyncError,
          });
        }

        // GET /api/rooms/:code/map?layer=all&period=30d (GPS tracks for heatmap)
        if (method === 'GET' && subRoute === 'map') {
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }

          const layer = SPORT_LAYERS[url.searchParams.get('layer')] ? url.searchParams.get('layer') : 'all';
          const rawPeriod = url.searchParams.get('period') || '30d';
          const period = ['7d', '30d', '90d', 'season'].includes(rawPeriod) ? rawPeriod : '30d';
          const { oldest, newest, label: periodLabel } = getPeriodRange(period);

          const visiblePlayers = (room.players || []).filter((p) => !p.hidden);
          const tracks = [];
          const playerSummary = [];
          let pendingGpsCount = 0;

          for (const p of visiblePlayers) {
            let pTracks = 0;
            let pPending = 0;
            for (const act of Array.isArray(p.activities) ? p.activities : []) {
              const d = String(act.date || act.start_date_local || '').slice(0, 10);
              if (!d || d < oldest || d > newest) continue;
              const actLayer = act.layer || classifySportLayer(act.type, act.name, act.description);
              if (layer !== 'all' && actLayer !== layer) continue;

              if (act.polyline) {
                pTracks += 1;
                tracks.push({
                  id: act.id,
                  playerId: p.id,
                  playerName: p.name,
                  capNumber: p.capNumber || '1',
                  playerColor: p.color || '#0EA5E9',
                  date: d,
                  name: act.name || act.type || 'Trénink',
                  type: act.type || 'Workout',
                  layer: actLayer,
                  distanceKm: Math.round((Number(act.distance || 0) / 1000) * 10) / 10,
                  movingMin: Math.round(Number(act.moving_time || 0) / 60),
                  load: Math.round(Number(act.icu_training_load || 0)),
                  polyline: act.polyline,
                  bounds: act.bounds || null,
                  gpsSource: act.gpsSource || 'intervals',
                });
              } else if (!act.gpsChecked && isGpsCandidateActivity(act)) {
                pPending += 1;
                pendingGpsCount += 1;
              }
            }
            playerSummary.push({
              id: p.id,
              name: p.name,
              capNumber: p.capNumber || '1',
              color: p.color || '#0EA5E9',
              tracksCount: pTracks,
              pendingGpsCount: pPending,
            });
          }

          tracks.sort((a, b) => String(b.date).localeCompare(String(a.date)));

          return sendJson(res, 200, {
            roomCode: room.code,
            isDemo: Boolean(room.isDemo),
            layer,
            period,
            periodLabel,
            oldest,
            newest,
            hasMapyApiKey: Boolean(process.env.MAPY_API_KEY),
            tracksCount: tracks.length,
            pendingGpsCount,
            players: playerSummary,
            tracks,
          });
        }

        // POST /api/rooms/:code/map/sync (fetch missing GPS tracks round-robin across all players for period/layer)
        if (method === 'POST' && subRoute === 'map/sync') {
          if (enforceRateLimit('heavySync', req, res)) return;
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }
          if (room.isDemo) {
            return sendJson(res, 200, {
              ok: true,
              checkedCount: 0,
              withGpsCount: 0,
              remainingCount: 0,
              rateLimited: false,
            });
          }

          const body = await readJsonBody(req);
          const rawPeriod = String(body.period || 'all');
          const hasPeriodRange = ['7d', '30d', '90d', 'season'].includes(rawPeriod);
          const range = hasPeriodRange ? getPeriodRange(rawPeriod) : { oldest: null, newest: null };
          const layer = SPORT_LAYERS[body.layer] ? body.layer : 'all';
          const maxBatch = Math.max(1, Math.min(40, Number(body.maxBatch) || 32));

          const teamApiKey = store.getRoomTeamApiKey(room);
          const playerEntries = [];
          for (const p of (room.players || []).filter((pl) => !pl.hidden && !pl.isDemo)) {
            const apiKey =
              store.getPlayerApiKey(p) || (p.source === 'followed' ? teamApiKey : null) || teamApiKey;
            if (!apiKey) continue;
            playerEntries.push({ activities: p.activities || [], apiKey });
          }

          const resSync = await syncRoomGpsRoundRobin({
            playerEntries,
            maxBatch,
            oldest: range.oldest,
            newest: range.newest,
            layer,
            fetchMapFn,
          });

          if (resSync.checkedCount > 0) {
            store.save({ roomCode: room.code });
            await store.flush();
          }

          return sendJson(res, 200, {
            ok: true,
            checkedCount: resSync.checkedCount,
            withGpsCount: resSync.withGpsCount,
            remainingCount: resSync.remainingCount,
            rateLimited: Boolean(resSync.rateLimited),
          });
        }

        // POST /api/rooms/:code/players/:playerId/gpx (manual .gpx upload)
        const playerGpxMatch = /^players\/([^/]+)\/gpx$/.exec(subRoute);
        if (method === 'POST' && playerGpxMatch) {
          const playerId = decodeURIComponent(playerGpxMatch[1]);
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }
          if (room.isDemo) {
            return sendJson(res, 400, {
              error: 'Do ukázkové místnosti DEMO-POLO nelze nahrávat vlastní GPX soubory. Založ si vlastní místnost.',
            });
          }

          const targetPlayer = (room.players || []).find((p) => p.id === playerId);
          if (!targetPlayer) {
            return sendJson(res, 404, { error: 'Hráč nebyl nalezen.' });
          }
          const token = String(req.headers['x-player-token'] || '');
          const roomAdminToken = String(req.headers['x-room-admin-token'] || '');
          if (
            !store.isPlayerTokenValid(targetPlayer, token) &&
            !store.isRoomAdmin(room, roomAdminToken)
          ) {
            return sendJson(res, 403, {
              error: 'Nahrávat GPX trasy může pouze správce místnosti nebo hráč ke svému připojenému účtu.',
            });
          }

          const body = await readJsonBody(req, 5 * 1024 * 1024);
          const files = Array.isArray(body.files) ? body.files : [];
          if (files.length === 0) {
            return sendJson(res, 400, { error: 'Vyber alespoň jeden .gpx soubor.' });
          }

          const parsed = [];
          const errors = [];
          for (const f of files.slice(0, 25)) {
            const filename = String(f?.filename || 'trasa.gpx');
            try {
              const rec = parseGpxXml(f?.content || '', filename);
              parsed.push(rec);
            } catch (err) {
              errors.push({
                filename,
                error: err instanceof Error ? err.message : 'Neplatný GPX soubor.',
              });
            }
          }

          if (parsed.length === 0) {
            return sendJson(res, 400, {
              error: errors[0]?.error || 'Žádný z nahraných souborů neobsahuje platnou GPX trasu.',
              errors,
            });
          }

          const { addedCount } = store.appendPlayerGpxActivities(roomCode, playerId, parsed);
          await store.flush();

          return sendJson(res, 200, {
            ok: true,
            parsedCount: parsed.length,
            addedCount,
            errors,
          });
        }

        // PATCH /api/rooms/:code/players/:playerId (hide or unhide player)
        const playerMatch = /^players\/([^/]+)$/.exec(subRoute);
        if (method === 'PATCH' && playerMatch) {
          const playerId = decodeURIComponent(playerMatch[1]);
          const token = String(req.headers['x-player-token'] || '');
          const roomAdminToken = String(req.headers['x-room-admin-token'] || '');
          const body = await readJsonBody(req);
          const updated = store.setPlayerHidden(roomCode, playerId, Boolean(body.hidden), {
            playerToken: token,
            roomAdminToken,
          });
          await store.flush();
          return sendJson(res, 200, {
            ok: true,
            player: { id: updated.id, name: updated.name, hidden: Boolean(updated.hidden) },
          });
        }

        // DELETE /api/rooms/:code/players/:playerId
        if (method === 'DELETE' && playerMatch) {
          const playerId = decodeURIComponent(playerMatch[1]);
          const token = req.headers['x-player-token'] || '';
          const roomAdminToken = req.headers['x-room-admin-token'] || '';
          store.removePlayer(roomCode, playerId, String(token), String(roomAdminToken));
          await store.flush();
          return sendJson(res, 200, { ok: true });
        }
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'API endpoint nebyl nalezen.' });
      }

      const rawPath = String(req.url || '/').split('?')[0];
      serveStaticFile(rawPath, res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Neočekávaná chyba serveru.';
      const status =
        Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
          ? err.statusCode
          : /nenalezen|neplatn|zadej|existuje|oprávnění|příliš velký|chybí|nelze|pouze.*správce|neodpovídá|nebyla založena|nemá správce|maximální/i.test(
                msg
              )
            ? 400
            : 500;
      sendJson(res, status, { error: msg });
    }
  });

  return { server, store };
}

// Start server if invoked directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4200);
  const host = String(process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
  const { server, store } = createArenaServer();
  server.listen(port, host, () => {
    console.log(`Intervals Arena běží na http://${host === '0.0.0.0' ? 'localhost' : host}:${port} (úložiště: ${store.storageMode})`);
  });
}
