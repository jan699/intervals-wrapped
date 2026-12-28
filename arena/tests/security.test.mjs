import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createArenaServer } from '../server/index.js';
import { getClientIp } from '../server/security.js';
import { generateRoomCode, sanitizeRoomCode } from '../server/store.js';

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

test('room codes have >= 48 bits of entropy, sanitizeRoomCode preserves them, and ?codes= is capped & rate-limited', async () => {
  for (let i = 0; i < 20; i += 1) {
    const code = generateRoomCode();
    const parts = code.split('-');
    assert.equal(parts.length, 2);
    assert.match(parts[1], /^[0-9A-F]{12}$/, `Expected 12 hex chars in ${code}`);
    assert.equal(sanitizeRoomCode(code), code, `sanitizeRoomCode must not truncate ${code}`);
  }
  assert.equal(sanitizeRoomCode('DEMO-POLO'), 'DEMO-POLO');
  assert.equal(sanitizeRoomCode('POLO-1A2B'), 'POLO-1A2B');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-sec-enum-'));
  const { server } = createArenaServer({
    dataDir: tmpDir,
    rateLimits: {
      roomLookup: { windowMs: 60_000, max: 2 },
      createRoom: { windowMs: 60_000, max: 50 },
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Create 12 private rooms (including short legacy code)
    const createdCodes = [];
    const legacyRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Legacy Short', code: 'POLO-1A2B' }),
    });
    assert.equal(legacyRes.status, 201);
    createdCodes.push('POLO-1A2B');

    for (let i = 0; i < 11; i += 1) {
      const r = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `Team ${i}` }),
      });
      assert.equal(r.status, 201);
      const data = await r.json();
      createdCodes.push(data.room.code);
    }

    // Requesting 12 codes returns at most 10 private rooms (+ DEMO-POLO)
    const lookup1 = await fetch(`${baseUrl}/api/rooms?codes=${createdCodes.join(',')}`);
    assert.equal(lookup1.status, 200);
    const body1 = await lookup1.json();
    const nonDemo = body1.rooms.filter((r) => !r.isDemo);
    assert.equal(nonDemo.length, 10);
    assert.ok(nonDemo.some((r) => r.code === 'POLO-1A2B'));

    // 2nd lookup succeeds, 3rd hits dedicated roomLookup rate limit (429)
    const lookup2 = await fetch(`${baseUrl}/api/rooms?codes=POLO-1A2B`);
    assert.equal(lookup2.status, 200);
    const lookup3 = await fetch(`${baseUrl}/api/rooms?codes=POLO-1A2B`);
    assert.equal(lookup3.status, 429);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getClientIp ignores spoofed X-Forwarded-For from non-loopback and reads rightmost entry from trusted proxies', () => {
  // Non-loopback client spoofing X-Forwarded-For -> ignored
  const directLanReq = {
    socket: { remoteAddress: '10.0.1.50' },
    headers: { 'x-forwarded-for': '8.8.8.8, 1.1.1.1' },
  };
  assert.equal(getClientIp(directLanReq, { trustedProxies: [] }), '10.0.1.50');

  // Loopback IPv4 proxy (e.g. Tailscale Funnel) -> rightmost entry
  const funnelV4Req = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' },
  };
  assert.equal(getClientIp(funnelV4Req, { trustedProxies: [] }), '203.0.113.9');

  // IPv4-mapped loopback ::ffff:127.0.0.1 -> rightmost entry
  const funnelMappedReq = {
    socket: { remoteAddress: '::ffff:127.0.0.1' },
    headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.42' },
  };
  assert.equal(getClientIp(funnelMappedReq, { trustedProxies: [] }), '203.0.113.42');

  // Explicitly trusted proxy IP -> rightmost entry
  const customProxyReq = {
    socket: { remoteAddress: '10.0.0.2' },
    headers: { 'x-forwarded-for': '9.9.9.9, 198.51.100.77' },
  };
  assert.equal(getClientIp(customProxyReq, { trustedProxies: ['10.0.0.2'] }), '198.51.100.77');

  // On Render (RENDER=true), internal private proxy IPs (e.g. 10.x / 100.64.x) are trusted (rightmost XFF)
  const prevRender = process.env.RENDER;
  process.env.RENDER = 'true';
  try {
    const renderProxyReq = {
      socket: { remoteAddress: '::ffff:10.204.0.15' },
      headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.88' },
    };
    assert.equal(getClientIp(renderProxyReq), '203.0.113.88');
  } finally {
    if (prevRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = prevRender;
  }
});

test('oversized JSON bodies > 256 KB are rejected with 413 on standard routes, CSV join up to 2 MB succeeds, and ROOM_CREATE_SECRET gates creation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-sec-dos-'));
  const { server } = createArenaServer({ dataDir: tmpDir, rateLimitEnabled: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Oversized (> 256 KB) POST /api/rooms rejected with 413
    const hugePayload = JSON.stringify({ name: 'Big', pad: 'A'.repeat(300 * 1024) });
    const hugeRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: hugePayload,
    });
    assert.equal(hugeRes.status, 413);

    // 2. Create normal room, then upload a > 256 KB (< 2 MB) valid CSV via POST /join
    const roomRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'CSV Test Team', code: 'CSV-TEAM' }),
    });
    assert.equal(roomRes.status, 201);

    const today = new Date().toISOString().slice(0, 10);
    const header = 'id,start_date_local,type,name,moving_time,distance,icu_training_load\n';
    const row = `a1,${today}T10:00:00,Kayaking,Long training session description padding ${'X'.repeat(120)},3600,5000,60\n`;
    const csvText = header + row.repeat(2000); // ~350 KB (> 256 KB, < 2 MB)
    assert.ok(Buffer.byteLength(csvText, 'utf8') > 260 * 1024);

    const csvJoinRes = await fetch(`${baseUrl}/api/rooms/CSV-TEAM/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'csv', name: 'CSV Racer', csvText }),
    });
    assert.equal(csvJoinRes.status, 201);

    // 3. Optional ROOM_CREATE_SECRET gates POST /api/rooms
    const prevSecret = process.env.ROOM_CREATE_SECRET;
    process.env.ROOM_CREATE_SECRET = 'super_secret_gate_123';
    try {
      const blocked = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Blocked Team' }),
      });
      assert.equal(blocked.status, 403);

      const allowed = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-room-create-secret': 'super_secret_gate_123',
        },
        body: JSON.stringify({ name: 'Allowed Team' }),
      });
      assert.equal(allowed.status, 201);
    } finally {
      if (prevSecret === undefined) delete process.env.ROOM_CREATE_SECRET;
      else process.env.ROOM_CREATE_SECRET = prevSecret;
    }
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
