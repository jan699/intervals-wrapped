import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createArenaServer } from '../server/index.js';

test('private rooms are hidden from public GET /api/rooms unless explicitly listed via ?codes=', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-sec-rooms-'));
  const { server } = createArenaServer({ dataDir: tmpDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Soukromý tým', code: 'PRIV-1' }),
    });
    assert.equal(createRes.status, 201);

    const publicList = await (await fetch(`${baseUrl}/api/rooms`)).json();
    assert.deepEqual(
      publicList.rooms.map((r) => r.code),
      ['DEMO-POLO']
    );

    const knownList = await (await fetch(`${baseUrl}/api/rooms?codes=PRIV-1`)).json();
    const codes = knownList.rooms.map((r) => r.code);
    assert.ok(codes.includes('DEMO-POLO'));
    assert.ok(codes.includes('PRIV-1'));
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('tokens are stored hashed and legacy plaintext tokens are migrated on startup', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-sec-migrate-'));
  const legacyAdminToken = 'legacy_admin_tok_123456';
  const legacyPlayerToken = 'legacy_player_tok_654321';

  fs.writeFileSync(
    path.join(tmpDir, 'db.json'),
    JSON.stringify({
      rooms: {
        'LEGACY-1': {
          code: 'LEGACY-1',
          name: 'Legacy Room',
          createdAt: new Date().toISOString(),
          isDemo: false,
          roomAdminToken: legacyAdminToken,
          encryptedTeamApiKey: null,
          players: [
            {
              id: 'p-legacy',
              name: 'Honza',
              capNumber: '1',
              color: '#0EA5E9',
              playerToken: legacyPlayerToken,
              source: 'csv',
              isDemo: false,
              hidden: false,
              activities: [],
              wellness: [],
              events: [],
            },
          ],
          decisionAnswers: {},
        },
        'EMPTY-ADMIN': {
          code: 'EMPTY-ADMIN',
          name: 'No Admin Room',
          createdAt: new Date().toISOString(),
          isDemo: false,
          roomAdminTokenHashes: [],
          encryptedTeamApiKey: null,
          players: [],
          decisionAnswers: {},
        },
      },
    }),
    'utf8'
  );

  const { server } = createArenaServer({ dataDir: tmpDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const dbAfterBoot = fs.readFileSync(path.join(tmpDir, 'db.json'), 'utf8');
    assert.equal(dbAfterBoot.includes(legacyAdminToken), false);
    assert.equal(dbAfterBoot.includes(legacyPlayerToken), false);

    // Existing client tokens continue to authenticate after migration
    const hideRes = await fetch(`${baseUrl}/api/rooms/LEGACY-1/players/p-legacy`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-player-token': legacyPlayerToken,
      },
      body: JSON.stringify({ hidden: true }),
    });
    assert.equal(hideRes.status, 200);

    const delLegacyRoom = await fetch(`${baseUrl}/api/rooms/LEGACY-1`, {
      method: 'DELETE',
      headers: { 'x-room-admin-token': legacyAdminToken },
    });
    assert.equal(delLegacyRoom.status, 200);

    // Room with empty roomAdminTokenHashes CANNOT be deleted without valid admin token
    const delEmptyAdmin = await fetch(`${baseUrl}/api/rooms/EMPTY-ADMIN`, {
      method: 'DELETE',
    });
    assert.equal(delEmptyAdmin.status, 403);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('security headers, path traversal protection, and rate limiting are enforced', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-sec-headers-'));
  const { server } = createArenaServer({
    dataDir: tmpDir,
    rateLimits: {
      adminVerify: { windowMs: 60_000, max: 2 },
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Security headers on API & static HTML
    for (const p of ['/api/health', '/']) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.ok(res.headers.get('content-security-policy'));
      assert.ok(res.headers.get('permissions-policy'));
    }

    // 2. Path traversal and malformed URI encoding rejected (raw HTTP request without client normalization)
    const rawGet = (rawPath) =>
      new Promise((resolve, reject) => {
        const req = http.get(
          { hostname: '127.0.0.1', port: server.address().port, path: rawPath },
          (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({ status: res.statusCode, body }));
          }
        );
        req.on('error', reject);
      });

    const travRes = await rawGet('/%2e%2e/package.json');
    assert.equal(travRes.status, 403);
    assert.equal(travRes.body.includes('intervals-arena'), false);

    const badUriRes = await rawGet('/%E0%A4%A');
    assert.equal(badUriRes.status, 400);

    // 3. Rate limiting returns 429 with Retry-After after max attempts
    const r1 = await fetch(`${baseUrl}/api/rooms/DEMO-POLO/admin/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'bad' }),
    });
    const r2 = await fetch(`${baseUrl}/api/rooms/DEMO-POLO/admin/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'bad' }),
    });
    const r3 = await fetch(`${baseUrl}/api/rooms/DEMO-POLO/admin/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'bad' }),
    });
    assert.equal(r1.status, 400);
    assert.equal(r2.status, 400);
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
