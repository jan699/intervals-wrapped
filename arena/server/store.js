import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createDemoRoom } from './demo.js';
import {
  decryptSecret,
  encryptSecret,
  generateToken,
  hashToken,
  resolveEncryptionKey,
  timingSafeEqualStr,
} from './crypto.js';

const MAX_ROOMS = 200;
const MAX_PLAYERS_PER_ROOM = 60;
const MAX_ADMIN_TOKEN_HASHES = 10;
const MAX_ACTIVITIES_PER_PLAYER = 2000;
const MAX_DB_BYTES = 50 * 1024 * 1024;

const COLOR_PALETTE = [
  '#0EA5E9',
  '#FF5A36',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#38BDF8',
  '#F97316',
  '#22C55E',
  '#EAB308',
  '#FB7185',
];

export function sanitizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
}

export function generateRoomCode() {
  const prefixes = ['POLO', 'KAJAK', 'VODA', 'SPRINT', 'TYM', 'ARENA'];
  const prefix = prefixes[crypto.randomInt(prefixes.length)];
  const suffix = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `${prefix}-${suffix}`;
}

function capActivities(list) {
  if (!Array.isArray(list)) return [];
  if (list.length <= MAX_ACTIVITIES_PER_PLAYER) return list;
  return [...list]
    .sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')))
    .slice(0, MAX_ACTIVITIES_PER_PLAYER);
}

export class ArenaStore {
  constructor(dataDir, { remotePersistence = null } = {}) {
    this.dataDir = dataDir;
    this.dbFile = path.join(dataDir, 'db.json');
    this.encKey = resolveEncryptionKey(dataDir);
    this.remote = remotePersistence;
    this.storageMode = remotePersistence ? 'firebase' : 'local';
    this.data = { rooms: {} };
    this._saveChain = Promise.resolve();
    this._initPromise = null;
    this.loadLocal();
    this.ensureDemoRoom({ skipRemote: Boolean(remotePersistence) });
  }

  async init() {
    if (!this.remote) return;
    if (!this._initPromise) {
      this._initPromise = (async () => {
        const remoteData = await this.remote.load();
        if (remoteData && remoteData.rooms && Object.keys(remoteData.rooms).length > 0) {
          this.data = remoteData;
          const migrated = this.migrateLegacyTokens();
          this.writeLocal();
          this.ensureDemoRoom({ skipRemote: true });
          if (migrated) {
            this.save();
            await this.flush();
          }
        } else {
          this.ensureDemoRoom({ skipRemote: true });
        }
      })();
    }
    return this._initPromise;
  }

  migrateLegacyTokens() {
    let changed = false;
    for (const room of Object.values(this.data.rooms || {})) {
      if (!room || typeof room !== 'object') continue;
      if (typeof room.roomAdminToken === 'string' && room.roomAdminToken.trim()) {
        if (!Array.isArray(room.roomAdminTokenHashes)) {
          room.roomAdminTokenHashes = [];
        }
        const h = hashToken(room.roomAdminToken);
        if (h && !room.roomAdminTokenHashes.includes(h)) {
          room.roomAdminTokenHashes.push(h);
        }
        delete room.roomAdminToken;
        changed = true;
      }
      if (Array.isArray(room.players)) {
        for (const player of room.players) {
          if (!player || typeof player !== 'object') continue;
          if (typeof player.playerToken === 'string' && player.playerToken.trim()) {
            player.playerTokenHash = hashToken(player.playerToken);
            delete player.playerToken;
            changed = true;
          } else if ('playerToken' in player) {
            delete player.playerToken;
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  loadLocal() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (fs.existsSync(this.dbFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.dbFile, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.rooms) {
          this.data = parsed;
          if (this.migrateLegacyTokens()) {
            this.writeLocal();
          }
        }
      } catch {
        this.data = { rooms: {} };
      }
    }
  }

  writeLocal() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const serialized = JSON.stringify(this.data);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_DB_BYTES) {
      const err = new Error('Databáze serveru dosáhla maximální povolené velikosti úložiště.');
      err.statusCode = 413;
      throw err;
    }
    const tmpFile = `${this.dbFile}.tmp`;
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, this.dbFile);
  }

  save({ skipRemote = false, roomCode = null, deletedRoomCode = null } = {}) {
    this.writeLocal();
    if (!this.remote || skipRemote) return;

    if (deletedRoomCode) {
      if (deletedRoomCode === 'DEMO-POLO') return;
      if (typeof this.remote.deleteRoom === 'function') {
        this._saveChain = this._saveChain
          .catch(() => {})
          .then(() => this.remote.deleteRoom(deletedRoomCode));
        return;
      }
    }

    if (roomCode) {
      const cleanCode = sanitizeRoomCode(roomCode);
      const room = this.data.rooms[cleanCode];
      if (!room || cleanCode === 'DEMO-POLO' || room.isDemo) return;
      if (typeof this.remote.saveRoom === 'function') {
        const roomSnapshot = JSON.parse(JSON.stringify(room));
        this._saveChain = this._saveChain
          .catch(() => {})
          .then(() => this.remote.saveRoom(cleanCode, roomSnapshot));
        return;
      }
    }

    const snapshot = JSON.parse(JSON.stringify(this.data));
    this._saveChain = this._saveChain
      .catch(() => {})
      .then(() => this.remote.save(snapshot));
  }

  async flush() {
    await this._saveChain;
  }

  ensureDemoRoom({ skipRemote = true } = {}) {
    const existing = this.data.rooms['DEMO-POLO'];
    if (!existing) {
      this.data.rooms['DEMO-POLO'] = createDemoRoom();
      this.save({ skipRemote: true });
      return;
    }

    // Upgrade legacy DEMO-POLO demo players that were saved before calendar events / decisions / GPS tracks existed
    const needsUpgrade =
      (Array.isArray(existing.players) &&
        existing.players.some(
          (p) =>
            p.isDemo &&
            (!Array.isArray(p.events) ||
              p.events.length === 0 ||
              !Array.isArray(p.activities) ||
              !p.activities.some((a) => Boolean(a.polyline)))
        )) ||
      !existing.decisionAnswers;
    if (needsUpgrade) {
      const fresh = createDemoRoom();
      const freshById = new Map(fresh.players.map((p) => [p.id, p]));
      existing.players = existing.players.map((p) =>
        p.isDemo && freshById.has(p.id) ? freshById.get(p.id) : p
      );
      existing.decisionAnswers = existing.decisionAnswers || fresh.decisionAnswers;
      this.save({ skipRemote: true });
    }
  }

  listRooms({ allowedCodes = null } = {}) {
    const allowedSet = allowedCodes
      ? new Set([...allowedCodes].map((c) => sanitizeRoomCode(c)).filter(Boolean))
      : null;

    return Object.values(this.data.rooms)
      .filter((r) => Boolean(r.isDemo) || Boolean(allowedSet && allowedSet.has(r.code)))
      .map((r) => {
        const all = Array.isArray(r.players) ? r.players : [];
        const visibleCount = all.filter((p) => !p.hidden).length;
        return {
          code: r.code,
          name: r.name,
          isDemo: Boolean(r.isDemo),
          hasTeamApiKey: Boolean(r.encryptedTeamApiKey || process.env.INTERVALS_TEAM_API_KEY),
          hasAdminToken: this.hasRoomAdminToken(r),
          playerCount: visibleCount,
          hiddenCount: all.length - visibleCount,
          createdAt: r.createdAt,
        };
      })
      .sort((a, b) => Number(b.isDemo) - Number(a.isDemo) || b.createdAt.localeCompare(a.createdAt));
  }

  getRoom(code) {
    const clean = sanitizeRoomCode(code);
    return this.data.rooms[clean] || null;
  }

  hasRoomAdminToken(room) {
    return Boolean(Array.isArray(room?.roomAdminTokenHashes) && room.roomAdminTokenHashes.length > 0);
  }

  isRoomAdmin(room, candidateToken) {
    if (!candidateToken || !this.hasRoomAdminToken(room)) return false;
    const candHash = hashToken(String(candidateToken).trim());
    if (!candHash) return false;
    return room.roomAdminTokenHashes.some((h) => timingSafeEqualStr(h, candHash));
  }

  isPlayerTokenValid(player, candidateToken) {
    if (!candidateToken || !player?.playerTokenHash) return false;
    const candHash = hashToken(String(candidateToken).trim());
    if (!candHash) return false;
    return timingSafeEqualStr(player.playerTokenHash, candHash);
  }

  verifyRoomAdminByApiKey(roomCode, apiKey) {
    const room = this.getRoom(roomCode);
    if (!room) throw new Error('Místnost nebyla nalezena.');
    if (room.isDemo) throw new Error('Ukázková místnost DEMO-POLO nemá správce.');

    const candidate = String(apiKey || '').trim();
    if (!candidate) throw new Error('Zadej svůj Intervals.icu API klíč správce.');

    const storedKey = this.getRoomTeamApiKey(room);
    if (!storedKey) {
      throw new Error('Tato místnost nebyla založena s týmovým API klíčem.');
    }

    const hashA = crypto.createHash('sha256').update(candidate).digest();
    const hashB = crypto.createHash('sha256').update(storedKey).digest();
    if (!crypto.timingSafeEqual(hashA, hashB)) {
      throw new Error('Zadaný API klíč neodpovídá správci této místnosti.');
    }

    const newToken = generateToken();
    const newHash = hashToken(newToken);
    if (!Array.isArray(room.roomAdminTokenHashes)) {
      room.roomAdminTokenHashes = [];
    }
    room.roomAdminTokenHashes.push(newHash);
    if (room.roomAdminTokenHashes.length > MAX_ADMIN_TOKEN_HASHES) {
      room.roomAdminTokenHashes = room.roomAdminTokenHashes.slice(-MAX_ADMIN_TOKEN_HASHES);
    }
    this.save({ roomCode: room.code });
    return newToken;
  }

  setRoomTeamApiKey(roomCode, apiKey) {
    const room = this.getRoom(roomCode);
    if (!room) throw new Error('Místnost nebyla nalezena.');
    const clean = String(apiKey || '').trim();
    if (!clean) return;
    room.encryptedTeamApiKey = encryptSecret(clean, this.encKey);
    this.save({ roomCode: room.code });
  }

  createRoom({ name, code, teamApiKey = null, skipSave = false }) {
    const cleanName = String(name || '').trim().slice(0, 60);
    if (!cleanName) {
      throw new Error('Zadej název týmu nebo místnosti.');
    }

    const nonDemoCount = Object.values(this.data.rooms).filter((r) => !r.isDemo).length;
    if (nonDemoCount >= MAX_ROOMS) {
      throw new Error('Byl dosažen maximální počet místností na serveru.');
    }

    let finalCode = sanitizeRoomCode(code);
    if (!finalCode) {
      do {
        finalCode = generateRoomCode();
      } while (this.data.rooms[finalCode]);
    } else if (finalCode.length < 3) {
      throw new Error('Kód místnosti musí mít alespoň 3 znaky (písmena/čísla).');
    } else if (this.data.rooms[finalCode]) {
      throw new Error(`Místnost s kódem ${finalCode} už existuje. Zvol jiný kód.`);
    }

    const encryptedTeamApiKey = teamApiKey ? encryptSecret(teamApiKey, this.encKey) : null;
    const roomAdminToken = generateToken();

    const room = {
      code: finalCode,
      name: cleanName,
      createdAt: new Date().toISOString(),
      isDemo: false,
      roomAdminTokenHashes: [hashToken(roomAdminToken)],
      encryptedTeamApiKey,
      players: [],
      decisionAnswers: {},
    };
    this.data.rooms[finalCode] = room;
    if (!skipSave) {
      this.save({ roomCode: finalCode });
    }
    return { room, roomAdminToken };
  }

  deleteRoom(roomCode, roomAdminToken = '') {
    const clean = sanitizeRoomCode(roomCode);
    const room = this.data.rooms[clean];
    if (!room) throw new Error('Místnost nebyla nalezena.');
    if (room.isDemo || clean === 'DEMO-POLO') {
      throw new Error('Ukázkovou místnost DEMO-POLO nelze smazat.');
    }
    if (!this.isRoomAdmin(room, roomAdminToken)) {
      const err = new Error(
        'Místnost může smazat pouze její správce (přihlas se přes svůj API klíč správce).'
      );
      err.statusCode = 403;
      throw err;
    }
    delete this.data.rooms[clean];
    this.save({ deletedRoomCode: clean });
    return clean;
  }

  getRoomTeamApiKey(room) {
    if (room?.encryptedTeamApiKey) {
      return decryptSecret(room.encryptedTeamApiKey, this.encKey);
    }
    return process.env.INTERVALS_TEAM_API_KEY ? String(process.env.INTERVALS_TEAM_API_KEY).trim() : null;
  }

  upsertPlayer(roomCode, payload) {
    const room = this.getRoom(roomCode);
    if (!room) {
      throw new Error('Místnost nebyla nalezena.');
    }

    const name = String(payload.name || '').trim().slice(0, 32);
    if (!name) {
      throw new Error('Zadej své jméno nebo přezdívku.');
    }

    const capNumber = String(payload.capNumber || '').trim().replace(/[^0-9A-Z]/gi, '').slice(0, 3) || String(room.players.length + 1);
    const color = /^#[0-9a-f]{6}$/i.test(String(payload.color || ''))
      ? String(payload.color)
      : COLOR_PALETTE[room.players.length % COLOR_PALETTE.length];

    const encryptedApiKey = payload.apiKey ? encryptSecret(payload.apiKey, this.encKey) : null;

    // Update existing player if matching playerToken or same athleteId (non-'0')
    let existing = null;
    if (payload.playerToken) {
      existing = room.players.find((p) => this.isPlayerTokenValid(p, payload.playerToken));
    }
    if (!existing && payload.athleteId && payload.athleteId !== '0') {
      existing = room.players.find((p) => p.athleteId && p.athleteId === payload.athleteId);
    }

    if (existing) {
      const incomingSource = payload.source || existing.source;
      existing.name = name;
      existing.capNumber = capNumber;
      existing.color = color;
      // Do not downgrade an existing personal API player to 'followed'
      if (!(existing.source === 'api' && incomingSource === 'followed')) {
        existing.source = incomingSource;
      }
      existing.hidden = false;
      if (encryptedApiKey) existing.encryptedApiKey = encryptedApiKey;
      if (payload.athleteId) existing.athleteId = payload.athleteId;
      existing.activities = payload.activities
        ? capActivities(this.mergeActivitiesPreservingGps(existing.activities, payload.activities))
        : existing.activities;
      existing.wellness = payload.wellness || existing.wellness;
      existing.events = payload.events || existing.events || [];
      existing.omittedStravaCount = payload.omittedStravaCount ?? existing.omittedStravaCount ?? 0;
      existing.lastSyncedAt = new Date().toISOString();

      let returnedToken = null;
      if (payload.source === 'followed') {
        returnedToken = null;
      } else if (payload.playerToken && this.isPlayerTokenValid(existing, payload.playerToken)) {
        returnedToken = payload.playerToken;
      } else {
        returnedToken = generateToken();
        existing.playerTokenHash = hashToken(returnedToken);
      }

      if (!payload.skipSave) {
        this.save({ roomCode: room.code });
      }
      return { player: existing, playerToken: returnedToken };
    }

    if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
      throw new Error(`Místnost dosáhla maximálního počtu hráčů (${MAX_PLAYERS_PER_ROOM}).`);
    }

    const source = payload.source || 'api';
    const playerToken = source === 'followed' ? null : generateToken();
    const player = {
      id: `p-${crypto.randomBytes(6).toString('hex')}`,
      name,
      capNumber,
      color,
      athleteId: payload.athleteId || null,
      encryptedApiKey,
      playerTokenHash: playerToken ? hashToken(playerToken) : null,
      source,
      isDemo: false,
      hidden: false,
      joinedAt: new Date().toISOString(),
      lastSyncedAt: new Date().toISOString(),
      omittedStravaCount: payload.omittedStravaCount || 0,
      activities: capActivities(payload.activities || []),
      wellness: payload.wellness || [],
      events: payload.events || [],
    };

    room.players.push(player);
    if (!payload.skipSave) {
      this.save({ roomCode: room.code });
    }
    return { player, playerToken };
  }

  mergeActivitiesPreservingGps(existingActivities = [], incomingActivities = []) {
    const existingById = new Map();
    const manualGpx = [];
    for (const act of Array.isArray(existingActivities) ? existingActivities : []) {
      if (!act) continue;
      if (act.id) existingById.set(String(act.id), act);
      if (act.gpsSource === 'gpx') manualGpx.push(act);
    }

    const seenIds = new Set();
    const merged = (Array.isArray(incomingActivities) ? incomingActivities : []).map((act) => {
      const id = String(act.id || '');
      if (id) seenIds.add(id);
      const prev = id ? existingById.get(id) : null;
      if (!prev) return act;
      return {
        ...act,
        ...(act.polyline ? {} : prev.polyline ? { polyline: prev.polyline } : {}),
        ...(act.bounds ? {} : prev.bounds ? { bounds: prev.bounds } : {}),
        ...(act.gpsChecked || prev.gpsChecked ? { gpsChecked: true } : {}),
        ...(act.gpsSource ? {} : prev.gpsSource ? { gpsSource: prev.gpsSource } : {}),
      };
    });

    for (const gpxAct of manualGpx) {
      if (!seenIds.has(String(gpxAct.id))) {
        merged.push(gpxAct);
      }
    }
    return capActivities(merged);
  }

  appendPlayerGpxActivities(roomCode, playerId, gpxActivities = []) {
    const room = this.getRoom(roomCode);
    if (!room) throw new Error('Místnost nebyla nalezena.');
    const player = room.players.find((p) => p.id === playerId);
    if (!player) throw new Error('Hráč nebyl nalezen.');
    if (!Array.isArray(player.activities)) player.activities = [];

    let addedCount = 0;
    for (const item of gpxActivities) {
      if (!item || !item.polyline) continue;
      // Avoid exact duplicate GPX uploads (same date, distance within 50m, and name)
      const duplicate = player.activities.some(
        (a) =>
          a.gpsSource === 'gpx' &&
          a.date === item.date &&
          Math.abs(Number(a.distance || 0) - Number(item.distance || 0)) <= 50 &&
          String(a.name || '') === String(item.name || '')
      );
      if (duplicate) continue;
      player.activities.push(item);
      addedCount += 1;
    }

    if (addedCount > 0) {
      player.activities = capActivities(player.activities);
      this.save({ roomCode: room.code });
    }
    return { player, addedCount };
  }

  getPlayerApiKey(player) {
    if (!player?.encryptedApiKey) return null;
    return decryptSecret(player.encryptedApiKey, this.encKey);
  }

  updatePlayerSyncData(
    roomCode,
    playerId,
    { activities, wellness, events, omittedStravaCount, athleteId },
    { skipSave = false } = {}
  ) {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return null;

    player.activities = this.mergeActivitiesPreservingGps(player.activities, activities);
    player.wellness = wellness;
    if (Array.isArray(events)) player.events = events;
    player.omittedStravaCount = omittedStravaCount || 0;
    if (athleteId) player.athleteId = athleteId;
    player.lastSyncedAt = new Date().toISOString();
    if (!skipSave) {
      this.save({ roomCode: room.code });
    }
    return player;
  }

  setPlayerHidden(roomCode, playerId, hidden, { playerToken = '', roomAdminToken = '' } = {}) {
    const room = this.getRoom(roomCode);
    if (!room) throw new Error('Místnost nebyla nalezena.');
    if (room.isDemo) {
      throw new Error('V ukázkové místnosti DEMO-POLO nelze skrývat hráče.');
    }
    const target = room.players.find((p) => p.id === playerId);
    if (!target) throw new Error('Hráč nebyl nalezen.');

    const hasPlayerAuth = this.isPlayerTokenValid(target, playerToken);
    const hasRoomAdminAuth = this.isRoomAdmin(room, roomAdminToken);
    if (!hasPlayerAuth && !hasRoomAdminAuth) {
      const err = new Error(
        'Skrývat nebo zobrazovat hráče může pouze správce místnosti nebo hráč u svého připojeného účtu.'
      );
      err.statusCode = 403;
      throw err;
    }

    target.hidden = Boolean(hidden);
    this.save({ roomCode: room.code });
    return target;
  }

  removePlayer(roomCode, playerId, playerToken, roomAdminToken = '') {
    const room = this.getRoom(roomCode);
    if (!room) throw new Error('Místnost nebyla nalezena.');
    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) throw new Error('Hráč nebyl nalezen.');

    const target = room.players[idx];
    if (target.isDemo) {
      throw new Error('Demo hráče nelze z ukázkové místnosti odstranit.');
    }

    const hasPlayerAuth = this.isPlayerTokenValid(target, playerToken);
    const hasRoomAdminAuth = this.isRoomAdmin(room, roomAdminToken);

    if (!hasPlayerAuth && !hasRoomAdminAuth) {
      const err = new Error(
        'Trvale smazat hráče může pouze správce místnosti (nebo hráč u svého připojeného účtu).'
      );
      err.statusCode = 403;
      throw err;
    }

    room.players.splice(idx, 1);

    // Clean up any saved decision answers belonging to the deleted player
    if (room.decisionAnswers && typeof room.decisionAnswers === 'object') {
      for (const decMap of Object.values(room.decisionAnswers)) {
        if (decMap && typeof decMap === 'object' && playerId in decMap) {
          delete decMap[playerId];
        }
      }
    }

    this.save({ roomCode: room.code });
    return true;
  }

  saveDecisionAnswer(
    roomCode,
    { decisionKey, playerId, playerToken, choice, reason, syncedToIntervals = false, eventMeta = null, createdActivityId = null }
  ) {
    const room = this.getRoom(roomCode);
    if (!room) throw new Error('Místnost nebyla nalezena.');
    const player = room.players.find((p) => p.id === playerId);
    if (!player) throw new Error('Hráč nebyl nalezen.');

    if (!player.isDemo && !this.isPlayerTokenValid(player, playerToken)) {
      const err = new Error(
        'Zapisovat odpovědi přímo z webu lze jen po přihlášení vlastním Intervals.icu API klíčem.'
      );
      err.statusCode = 403;
      throw err;
    }

    const cleanChoice = String(choice || '').trim().toUpperCase();
    if (cleanChoice !== 'A' && cleanChoice !== 'B') {
      throw new Error('Zvol prosím možnost A nebo B.');
    }

    const cleanReason = String(reason || '').trim().slice(0, 1200);
    if (!cleanReason) {
      throw new Error('Napiš prosím krátké zdůvodnění své volby.');
    }

    if (!room.decisionAnswers || typeof room.decisionAnswers !== 'object') {
      room.decisionAnswers = {};
    }
    if (!room.decisionAnswers[decisionKey]) {
      room.decisionAnswers[decisionKey] = {};
    }

    const record = {
      choice: cleanChoice,
      reason: cleanReason,
      answeredAt: new Date().toISOString(),
      syncedToIntervals: Boolean(syncedToIntervals),
    };
    room.decisionAnswers[decisionKey][player.id] = record;

    // Also record a local completed activity so the quest bonus applies immediately
    if (eventMeta && eventMeta.date && eventMeta.name) {
      const actId = createdActivityId || `dec-${decisionKey}-${player.id}`;
      const existingAct = (player.activities || []).find(
        (a) => a.id === actId || (a.date === eventMeta.date && a.name === eventMeta.name)
      );
      if (!existingAct) {
        player.activities = player.activities || [];
        player.activities.push({
          id: actId,
          date: eventMeta.date,
          type: eventMeta.type || 'Other',
          name: eventMeta.name,
          description: `Volba: ${cleanChoice}\nZdůvodnění: ${cleanReason}`,
          layer: 'other',
          moving_time: Number(eventMeta.moving_time) > 0 ? Number(eventMeta.moving_time) : 900,
          distance: 0,
          icu_training_load: 15,
          average_heartrate: 0,
        });
      } else {
        existingAct.description = `Volba: ${cleanChoice}\nZdůvodnění: ${cleanReason}`;
      }
    }

    this.save({ roomCode: room.code });
    return record;
  }
}
