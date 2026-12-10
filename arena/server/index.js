import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRaceSnapshot, METRICS, SPORT_LAYERS } from './analytics.js';
import { createFirebasePersistenceFromEnv } from './firebase.js';
import {
  fetchFollowedAthletes,
  markDecisionDoneInIntervals,
  parseIntervalsCsv,
  postActivityMessageInIntervals,
  syncAthleteFromIntervals,
} from './intervals.js';
import { ArenaStore } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Požadavek je příliš velký (max 6 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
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
    req.on('error', reject);
  });
}

function serveStaticFile(reqPath, res) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);

  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stat) => {
    const fileToServe = !err && stat.isFile() ? resolved : path.join(PUBLIC_DIR, 'index.html');
    const ext = path.extname(fileToServe).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(fileToServe).pipe(res);
  });
}

export function createArenaServer({
  dataDir,
  syncFn = syncAthleteFromIntervals,
  markDecisionFn = markDecisionDoneInIntervals,
  fetchFollowedFn = fetchFollowedAthletes,
  postMessageFn = postActivityMessageInIntervals,
  remotePersistence = undefined,
} = {}) {
  const resolvedDataDir = dataDir || process.env.DATA_DIR || path.resolve(__dirname, '..', 'data');
  const remote =
    remotePersistence !== undefined ? remotePersistence : createFirebasePersistenceFromEnv();
  const store = new ArenaStore(resolvedDataDir, { remotePersistence: remote });

  // Kick off background hydration immediately on server boot
  store.init().catch((err) => {
    console.error('[Intervals Arena] Chyba při načítání Firebase RTDB:', err.message);
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    try {
      if (pathname.startsWith('/api/')) {
        await store.init();
      }

      // Health & metadata
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          storage: store.storageMode,
          hasTeamApiKey: Boolean(process.env.INTERVALS_TEAM_API_KEY),
          layers: SPORT_LAYERS,
          metrics: METRICS,
        });
      }

      // List followed / coached athletes from Intervals.icu using 1 API key
      if (method === 'POST' && pathname === '/api/intervals/followed') {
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

      // List rooms (demo + created rooms)
      if (method === 'GET' && pathname === '/api/rooms') {
        return sendJson(res, 200, { rooms: store.listRooms() });
      }

      // Create a new room (optionally importing checked followed athletes via 1 team API key)
      if (method === 'POST' && pathname === '/api/rooms') {
        const body = await readJsonBody(req);
        const teamApiKey = String(body.teamApiKey || process.env.INTERVALS_TEAM_API_KEY || '').trim();
        const selectedAthletes = Array.isArray(body.selectedAthletes) ? body.selectedAthletes : [];

        const room = store.createRoom({
          name: body.name,
          code: body.code,
          teamApiKey: teamApiKey || null,
        });

        let importedCount = 0;
        const importErrors = [];
        if (selectedAthletes.length > 0 && teamApiKey) {
          for (const item of selectedAthletes) {
            const athleteId = String(item?.athleteId || item?.id || '').trim();
            if (!athleteId) continue;
            try {
              const synced = await syncFn({ athleteId, apiKey: teamApiKey });
              const displayName =
                String(item?.name || '').replace(/\s*\(já\)\s*$/i, '').trim() ||
                synced.profileName ||
                athleteId;
              store.upsertPlayer(room.code, {
                name: displayName,
                athleteId: synced.athleteId,
                source: 'followed',
                activities: synced.activities,
                wellness: synced.wellness,
                events: synced.events || [],
                omittedStravaCount: synced.omittedStravaCount,
              });
              importedCount += 1;
            } catch (err) {
              importErrors.push({
                athleteId,
                name: item?.name || athleteId,
                error: err instanceof Error ? err.message : 'Nepodařilo se načíst.',
              });
            }
          }
        }

        await store.flush();
        return sendJson(res, 201, {
          room: {
            code: room.code,
            name: room.name,
            createdAt: room.createdAt,
            isDemo: false,
            hasTeamApiKey: Boolean(room.encryptedTeamApiKey || process.env.INTERVALS_TEAM_API_KEY),
            hasAdminToken: Boolean(room.roomAdminToken),
            playerCount: room.players.length,
          },
          roomAdminToken: room.roomAdminToken,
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
          for (const item of selectedAthletes) {
            const athleteId = String(item?.athleteId || item?.id || '').trim();
            if (!athleteId) continue;
            try {
              const synced = await syncFn({ athleteId, apiKey });
              const displayName =
                String(item?.name || '').replace(/\s*\(já\)\s*$/i, '').trim() ||
                synced.profileName ||
                athleteId;
              store.upsertPlayer(room.code, {
                name: displayName,
                athleteId: synced.athleteId,
                source: 'followed',
                activities: synced.activities,
                wellness: synced.wellness,
                events: synced.events || [],
                omittedStravaCount: synced.omittedStravaCount,
              });
              importedCount += 1;
            } catch (err) {
              importErrors.push({
                athleteId,
                name: item?.name || athleteId,
                error: err instanceof Error ? err.message : 'Nepodařilo se načíst.',
              });
            }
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
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }

          const body = await readJsonBody(req);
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

        // POST /api/rooms/:code/sync (refresh all API & followed players in room)
        if (method === 'POST' && subRoute === 'sync') {
          const room = store.getRoom(roomCode);
          if (!room) {
            return sendJson(res, 404, { error: `Místnost „${roomCode}“ nebyla nalezena.` });
          }

          const roomTeamKey = store.getRoomTeamApiKey(room);
          const results = [];
          for (const player of room.players) {
            if (player.hidden) continue;
            const personalKey =
              player.source === 'api' && player.encryptedApiKey ? store.getPlayerApiKey(player) : null;
            const keyToUse = personalKey || (player.source === 'followed' ? roomTeamKey : null);
            if (!keyToUse) continue;

            try {
              const synced = await syncFn({
                athleteId: player.athleteId || '0',
                apiKey: keyToUse,
              });
              store.updatePlayerSyncData(room.code, player.id, synced);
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
            } catch (err) {
              results.push({ id: player.id, name: player.name, status: 'error', error: err.message });
            }
          }
          await store.flush();

          const okResults = results.filter((r) => r.status === 'ok');
          return sendJson(res, 200, {
            syncedCount: okResults.length,
            totalActivities: okResults.reduce((s, r) => s + (r.count || 0), 0),
            totalEvents: okResults.reduce((s, r) => s + (r.eventsCount || 0), 0),
            totalDecisions: okResults.reduce((s, r) => s + (r.decisionsCount || 0), 0),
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
          const isFollowed = player.source === 'followed';
          if (!player.isDemo && !isFollowed && (!player.playerToken || player.playerToken !== token)) {
            return sendJson(res, 403, { error: 'Nemáš oprávnění odpovídat za tohoto hráče.' });
          }

          let syncedToIntervals = false;
          let intervalsSyncError = null;
          let createdActivityId = null;

          const personalKey =
            player.source === 'api' && player.encryptedApiKey ? store.getPlayerApiKey(player) : null;
          const roomTeamKey = store.getRoomTeamApiKey(room);
          const keyToUse = personalKey || (isFollowed ? roomTeamKey : null);

          if (body.syncToIntervals !== false && keyToUse) {
            try {
              const eventMeta = body.eventMeta || { name: 'Rozhodování' };
              // For followed players who already have a completed Intervals activity, post a comment on it
              const existingRealAct = (player.activities || []).find(
                (a) =>
                  a &&
                  a.id &&
                  !String(a.id).startsWith('dec-') &&
                  a.name === eventMeta.name &&
                  (!eventMeta.date || a.date === eventMeta.date)
              );

              if (isFollowed && !personalKey && existingRealAct) {
                const msgText = `[Intervals Arena · ${player.name}] Volba: ${body.choice}\nZdůvodnění: ${body.reason}`;
                await postMessageFn({
                  apiKey: keyToUse,
                  activityId: existingRealAct.id,
                  text: msgText,
                });
                syncedToIntervals = true;
                createdActivityId = existingRealAct.id;
              } else {
                const resMark = await markDecisionFn({
                  athleteId: player.athleteId || '0',
                  apiKey: keyToUse,
                  event: eventMeta,
                  choice: body.choice,
                  reason: body.reason,
                });
                syncedToIntervals = true;
                createdActivityId = resMark?.activityId || null;
              }
            } catch (err) {
              const rawMsg = err instanceof Error ? err.message : 'Zápis do Intervals.icu se nezdařil.';
              intervalsSyncError =
                isFollowed && /403/.test(rawMsg)
                  ? 'Follow API klíč má práva jen pro čtení – odpověď je uložena v Aréně.'
                  : rawMsg;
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

        // PATCH /api/rooms/:code/players/:playerId (hide or unhide player)
        const playerMatch = /^players\/([^/]+)$/.exec(subRoute);
        if (method === 'PATCH' && playerMatch) {
          const playerId = decodeURIComponent(playerMatch[1]);
          const body = await readJsonBody(req);
          const updated = store.setPlayerHidden(roomCode, playerId, Boolean(body.hidden));
          await store.flush();
          return sendJson(res, 200, {
            ok: true,
            player: { id: updated.id, name: updated.name, hidden: Boolean(updated.hidden) },
          });
        }

        // DELETE /api/rooms/:code/players/:playerId
        if (method === 'DELETE' && playerMatch) {
          const playerId = decodeURIComponent(playerMatch[1]);
          const token = req.headers['x-player-token'] || url.searchParams.get('token') || '';
          const roomAdminToken = req.headers['x-room-admin-token'] || '';
          store.removePlayer(roomCode, playerId, String(token), String(roomAdminToken));
          await store.flush();
          return sendJson(res, 200, { ok: true });
        }
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'API endpoint nebyl nalezen.' });
      }

      serveStaticFile(pathname, res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Neočekávaná chyba serveru.';
      const status =
        /nenalezen|neplatn|zadej|existuje|oprávnění|příliš velký|chybí|nelze|pouze.*správce|neodpovídá|nebyla založena|nemá správce/i.test(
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
  const { server, store } = createArenaServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`Intervals Arena běží na http://localhost:${port} (úložiště: ${store.storageMode})`);
  });
}
