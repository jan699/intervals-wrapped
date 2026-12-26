import crypto from 'node:crypto';

const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const FIREBASE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/firebase.database',
].join(' ');

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Parses FIREBASE_SERVICE_ACCOUNT_JSON whether passed as raw JSON or base64.
 */
export function parseServiceAccount(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;

  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  let jsonText = trimmed;
  if (!trimmed.startsWith('{')) {
    try {
      jsonText = Buffer.from(trimmed, 'base64').toString('utf8').trim();
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON není platný JSON ani Base64.');
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Nepodařilo se načíst FIREBASE_SERVICE_ACCOUNT_JSON (neplatný JSON).');
  }

  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON musí obsahovat client_email a private_key.');
  }

  return {
    ...parsed,
    private_key: String(parsed.private_key).replace(/\\n/g, '\n'),
    token_uri: parsed.token_uri || DEFAULT_TOKEN_URI,
  };
}

/**
 * Creates a signed RS256 JWT assertion for Google OAuth2 Service Account flow.
 */
export function createServiceAccountJwt(serviceAccount, nowSec = Math.floor(Date.now() / 1000)) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: FIREBASE_SCOPES,
      aud: serviceAccount.token_uri || DEFAULT_TOKEN_URI,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(serviceAccount.private_key));
  return `${signingInput}.${signature}`;
}

/**
 * Normalizes data read back from Firebase RTDB, which omits empty arrays/objects.
 */
export function normalizeHydratedDb(raw) {
  if (!raw || typeof raw !== 'object' || !raw.rooms || typeof raw.rooms !== 'object') {
    return { rooms: {} };
  }

  const rooms = {};
  for (const [code, room] of Object.entries(raw.rooms)) {
    if (!room || typeof room !== 'object') continue;
    const rawPlayers = Array.isArray(room.players)
      ? room.players
      : room.players && typeof room.players === 'object'
        ? Object.values(room.players)
        : [];

    const players = rawPlayers
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({
        ...p,
        activities: Array.isArray(p.activities) ? p.activities : [],
        wellness: Array.isArray(p.wellness) ? p.wellness : [],
        events: Array.isArray(p.events) ? p.events : [],
      }));

    const rawAdminHashes = Array.isArray(room.roomAdminTokenHashes)
      ? room.roomAdminTokenHashes
      : room.roomAdminTokenHashes && typeof room.roomAdminTokenHashes === 'object'
        ? Object.values(room.roomAdminTokenHashes)
        : [];
    const roomAdminTokenHashes = rawAdminHashes.filter((h) => typeof h === 'string' && h.length > 0);

    rooms[code] = {
      ...room,
      code: room.code || code,
      players,
      roomAdminTokenHashes,
      decisionAnswers:
        room.decisionAnswers && typeof room.decisionAnswers === 'object'
          ? room.decisionAnswers
          : {},
    };
  }

  return { rooms };
}

/**
 * Zero-dependency Google Firebase Realtime Database persistence backend.
 * Supports Service Account JSON (recommended, works with locked-down RTDB rules)
 * or legacy database secret.
 */
export class FirebasePersistence {
  constructor({ databaseUrl, serviceAccountJson, databaseSecret, dbPath = 'intervals_arena_db' }) {
    this.databaseUrl = String(databaseUrl || '').trim().replace(/\/+$/, '');
    this.dbPath = String(dbPath || 'intervals_arena_db').replace(/^\/+|\/+$/g, '');
    this.serviceAccount = parseServiceAccount(serviceAccountJson);
    this.databaseSecret = databaseSecret ? String(databaseSecret).trim() : null;

    this.cachedToken = null;
    this.tokenExpiresAt = 0;

    if (!this.databaseUrl) {
      throw new Error('FIREBASE_DATABASE_URL je prázdná.');
    }
  }

  async getAuthQuery() {
    if (this.serviceAccount) {
      const now = Date.now();
      if (this.cachedToken && now < this.tokenExpiresAt - 120_000) {
        return `access_token=${encodeURIComponent(this.cachedToken)}`;
      }

      const assertion = createServiceAccountJwt(this.serviceAccount);
      const res = await fetch(this.serviceAccount.token_uri || DEFAULT_TOKEN_URI, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Google OAuth2 token chyba (HTTP ${res.status}): ${text.slice(0, 200)}`);
      }

      const tokenData = await res.json();
      if (!tokenData.access_token) {
        throw new Error('Google OAuth2 nevrátil access_token.');
      }

      this.cachedToken = tokenData.access_token;
      this.tokenExpiresAt = now + (Number(tokenData.expires_in) || 3600) * 1000;
      return `access_token=${encodeURIComponent(this.cachedToken)}`;
    }

    if (this.databaseSecret) {
      return `auth=${encodeURIComponent(this.databaseSecret)}`;
    }

    return '';
  }

  async buildEndpointUrl(subPath = '', extraParams = []) {
    const authQuery = await this.getAuthQuery();
    const cleanSub = String(subPath || '').replace(/^\/+|\/+$/g, '');
    const fullPath = cleanSub ? `${this.dbPath}/${cleanSub}` : this.dbPath;
    const base = `${this.databaseUrl}/${fullPath}.json`;
    const params = [...extraParams];
    if (authQuery) params.push(authQuery);
    return params.length > 0 ? `${base}?${params.join('&')}` : base;
  }

  async load() {
    const url = await this.buildEndpointUrl();
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Firebase RTDB load selhal (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }

    const raw = await res.json();
    if (!raw) return null;
    return normalizeHydratedDb(raw);
  }

  async save(data) {
    const filteredRooms = {};
    for (const [code, room] of Object.entries(data?.rooms || {})) {
      if (code === 'DEMO-POLO' || room?.isDemo) continue;
      filteredRooms[code] = room;
    }
    const url = await this.buildEndpointUrl('', ['print=silent']);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rooms: filteredRooms }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Firebase RTDB save selhal (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }
  }

  async saveRoom(roomCode, roomData) {
    if (!roomCode || roomCode === 'DEMO-POLO' || roomData?.isDemo) return;
    const url = await this.buildEndpointUrl(`rooms/${encodeURIComponent(roomCode)}`, ['print=silent']);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(roomData),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Firebase RTDB saveRoom selhal (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }
  }

  async deleteRoom(roomCode) {
    if (!roomCode || roomCode === 'DEMO-POLO') return;
    const url = await this.buildEndpointUrl(`rooms/${encodeURIComponent(roomCode)}`, ['print=silent']);
    const res = await fetch(url, {
      method: 'DELETE',
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Firebase RTDB deleteRoom selhal (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }
  }
}

export function createFirebasePersistenceFromEnv(env = process.env) {
  const databaseUrl = env.FIREBASE_DATABASE_URL;
  if (!databaseUrl || !String(databaseUrl).trim()) return null;

  return new FirebasePersistence({
    databaseUrl,
    serviceAccountJson: env.FIREBASE_SERVICE_ACCOUNT_JSON,
    databaseSecret: env.FIREBASE_DATABASE_SECRET,
    dbPath: env.FIREBASE_DB_PATH || 'intervals_arena_db',
  });
}
