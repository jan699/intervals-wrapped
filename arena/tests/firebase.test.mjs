import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  createServiceAccountJwt,
  FirebasePersistence,
  normalizeHydratedDb,
  parseServiceAccount,
} from '../server/firebase.js';
import { createArenaServer } from '../server/index.js';

test('parseServiceAccount supports raw JSON, base64 JSON, and escaped newlines', () => {
  const sample = {
    client_email: 'arena@demo-project.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n',
  };

  const fromRaw = parseServiceAccount(JSON.stringify(sample));
  assert.equal(fromRaw.client_email, sample.client_email);
  assert.ok(fromRaw.private_key.includes('\nABC\n'));

  const b64 = Buffer.from(JSON.stringify(sample), 'utf8').toString('base64');
  const fromB64 = parseServiceAccount(b64);
  assert.equal(fromB64.client_email, sample.client_email);
  assert.ok(fromB64.private_key.includes('\nABC\n'));
});

test('createServiceAccountJwt produces a valid RS256 signed JWT', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const jwt = createServiceAccountJwt({
    client_email: 'arena@test.iam.gserviceaccount.com',
    private_key: privateKey,
  });

  const [headerB64, payloadB64, sigB64] = jwt.split('.');
  assert.ok(headerB64 && payloadB64 && sigB64);

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const sigBuf = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  assert.equal(verifier.verify(publicKey, sigBuf), true);
});

test('normalizeHydratedDb restores empty arrays omitted by Firebase RTDB', () => {
  const hydrated = normalizeHydratedDb({
    rooms: {
      'EMPTY-1': { code: 'EMPTY-1', name: 'Empty Team' },
      'TEAM-2': {
        code: 'TEAM-2',
        name: 'Active Team',
        players: [{ id: 'p1', name: 'Honza' }],
      },
    },
  });

  assert.deepEqual(hydrated.rooms['EMPTY-1'].players, []);
  assert.deepEqual(hydrated.rooms['TEAM-2'].players[0].activities, []);
  assert.deepEqual(hydrated.rooms['TEAM-2'].players[0].wellness, []);
});

test('FirebasePersistence survives full server restart with wiped local disk', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  // Mock Google OAuth2 + Firebase RTDB REST server
  let remoteDb = null;
  let tokenRequests = 0;
  const roomWrites = [];

  const mockFirebaseServer = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'POST' && url.pathname === '/oauth/token') {
      tokenRequests += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock_google_token_123', expires_in: 3600 }));
      return;
    }

    const isRoot = url.pathname === '/intervals_arena_db.json';
    const roomMatch = /^\/intervals_arena_db\/rooms\/([^/]+)\.json$/.exec(url.pathname);
    if (isRoot || roomMatch) {
      if (url.searchParams.get('access_token') !== 'mock_google_token_123') {
        res.writeHead(401);
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }

      if (isRoot && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(remoteDb));
        return;
      }

      if (isRoot && req.method === 'PUT') {
        assert.equal(url.searchParams.get('print'), 'silent');
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          remoteDb = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          res.writeHead(204);
          res.end();
        });
        return;
      }

      if (roomMatch && req.method === 'PUT') {
        assert.equal(url.searchParams.get('print'), 'silent');
        const code = decodeURIComponent(roomMatch[1]);
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          if (!remoteDb || typeof remoteDb !== 'object') remoteDb = { rooms: {} };
          if (!remoteDb.rooms) remoteDb.rooms = {};
          remoteDb.rooms[code] = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          roomWrites.push(code);
          res.writeHead(204);
          res.end();
        });
        return;
      }

      if (roomMatch && req.method === 'DELETE') {
        assert.equal(url.searchParams.get('print'), 'silent');
        const code = decodeURIComponent(roomMatch[1]);
        if (remoteDb?.rooms) delete remoteDb.rooms[code];
        res.writeHead(204);
        res.end();
        return;
      }
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockFirebaseServer.listen(0, '127.0.0.1', resolve));
  const fbPort = mockFirebaseServer.address().port;
  const fbBase = `http://127.0.0.1:${fbPort}`;

  const saJson = JSON.stringify({
    client_email: 'arena@test.iam.gserviceaccount.com',
    private_key: privateKey,
    token_uri: `${fbBase}/oauth/token`,
  });

  const tmpDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-fb-1-'));
  const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-fb-2-'));

  const mockSyncFn = async () => ({
    athleteId: 'i4242',
    profileName: 'Honza Polo',
    activities: [
      {
        id: 'act1',
        date: new Date().toISOString().slice(0, 10),
        type: 'CanoePolo',
        name: 'Večerní voda',
        layer: 'water',
        moving_time: 3600,
        distance: 6200,
        icu_training_load: 76,
      },
    ],
    wellness: [{ id: new Date().toISOString().slice(0, 10), ctl: 51, atl: 58 }],
    omittedStravaCount: 0,
  });

  const fb1 = new FirebasePersistence({ databaseUrl: fbBase, serviceAccountJson: saJson });
  const { server: server1 } = createArenaServer({
    dataDir: tmpDir1,
    syncFn: mockSyncFn,
    remotePersistence: fb1,
  });

  await new Promise((resolve) => server1.listen(0, '127.0.0.1', resolve));
  const url1 = `http://127.0.0.1:${server1.address().port}`;

  try {
    const health = await (await fetch(`${url1}/api/health`)).json();
    assert.equal(health.storage, 'firebase');

    const createRes = await fetch(`${url1}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'KVS Trvalá Liga', code: 'KVS-PERM' }),
    });
    assert.equal(createRes.status, 201);

    const joinRes = await fetch(`${url1}/api/rooms/KVS-PERM/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'api',
        name: 'Honza',
        capNumber: '7',
        color: '#0EA5E9',
        athleteId: '0',
        apiKey: 'secret_key_xyz',
      }),
    });
    assert.equal(joinRes.status, 201);
  } finally {
    server1.close();
  }

  // Boot second server with a brand-new empty local directory (simulates Render Free restart)
  const fb2 = new FirebasePersistence({ databaseUrl: fbBase, serviceAccountJson: saJson });
  const { server: server2 } = createArenaServer({
    dataDir: tmpDir2,
    syncFn: mockSyncFn,
    remotePersistence: fb2,
  });

  await new Promise((resolve) => server2.listen(0, '127.0.0.1', resolve));
  const url2 = `http://127.0.0.1:${server2.address().port}`;

  try {
    const raceRes = await fetch(`${url2}/api/rooms/KVS-PERM/race?layer=water&period=7d`);
    assert.equal(raceRes.status, 200);
    const raceData = await raceRes.json();
    assert.equal(raceData.room.name, 'KVS Trvalá Liga');
    assert.equal(raceData.standings.length, 1);
    assert.equal(raceData.standings[0].name, 'Honza');
    assert.equal(raceData.standings[0].score, 76);
    assert.ok(tokenRequests >= 2);
  } finally {
    server2.close();
    mockFirebaseServer.close();
    fs.rmSync(tmpDir1, { recursive: true, force: true });
    fs.rmSync(tmpDir2, { recursive: true, force: true });
  }
});
