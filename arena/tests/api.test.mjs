import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createArenaServer } from '../server/index.js';

test('HTTP API flow: create room, join via mocked Intervals API, never leak API key, sync & leave', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intervals-arena-test-'));

  const mockSyncFn = async ({ athleteId, apiKey }) => {
    assert.equal(apiKey, 'secret_test_key_999');
    return {
      athleteId: athleteId === '0' ? 'i99999' : athleteId,
      profileName: 'Jan Testovací',
      activities: [
        {
          id: 'a1',
          date: new Date().toISOString().slice(0, 10),
          type: 'CanoePolo',
          name: 'Večerní kanoepolo',
          layer: 'water',
          moving_time: 5400,
          distance: 7200,
          icu_training_load: 88,
          average_heartrate: 152,
        },
      ],
      wellness: [{ id: new Date().toISOString().slice(0, 10), ctl: 54, atl: 61 }],
      omittedStravaCount: 0,
    };
  };

  const { server } = createArenaServer({ dataDir: tmpDir, syncFn: mockSyncFn });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Demo room exists by default
    const demoRes = await fetch(`${baseUrl}/api/rooms/DEMO-POLO/race?layer=water&period=30d`);
    assert.equal(demoRes.status, 200);
    const demoData = await demoRes.json();
    assert.equal(demoData.room.code, 'DEMO-POLO');
    assert.equal(demoData.standings.length, 6);

    // 2. Create a custom team room
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'KVS Praha', code: 'KVS-TEST' }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.room.code, 'KVS-TEST');

    // 3. Join room with Intervals.icu API key
    const joinRes = await fetch(`${baseUrl}/api/rooms/KVS-TEST/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'api',
        name: 'Honza',
        capNumber: '7',
        color: '#0EA5E9',
        athleteId: '0',
        apiKey: 'secret_test_key_999',
      }),
    });
    assert.equal(joinRes.status, 201);
    const joined = await joinRes.json();
    assert.equal(joined.player.name, 'Honza');
    assert.ok(joined.playerToken);

    // 4. Race endpoint returns player stats and NEVER exposes API key or playerToken
    const raceRes = await fetch(`${baseUrl}/api/rooms/KVS-TEST/race?layer=water&metric=load&period=7d`);
    assert.equal(raceRes.status, 200);
    const raceText = await raceRes.text();
    assert.equal(raceText.includes('secret_test_key_999'), false);
    assert.equal(raceText.includes(joined.playerToken), false);
    const raceJson = JSON.parse(raceText);
    assert.equal(raceJson.standings.length, 1);
    assert.equal(raceJson.standings[0].score, 88);

    // 5. Sync room refreshes players using stored encrypted API key
    const syncRes = await fetch(`${baseUrl}/api/rooms/KVS-TEST/sync`, { method: 'POST' });
    assert.equal(syncRes.status, 200);
    const syncJson = await syncRes.json();
    assert.equal(syncJson.syncedCount, 1);

    // 6. Unauthorized delete fails; authorized delete succeeds
    const badDel = await fetch(`${baseUrl}/api/rooms/KVS-TEST/players/${joined.player.id}`, {
      method: 'DELETE',
      headers: { 'x-player-token': 'wrong-token' },
    });
    assert.equal(badDel.status, 400);

    const okDel = await fetch(`${baseUrl}/api/rooms/KVS-TEST/players/${joined.player.id}`, {
      method: 'DELETE',
      headers: { 'x-player-token': joined.playerToken },
    });
    assert.equal(okDel.status, 200);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
