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
    assert.equal(badDel.status, 403);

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

test('Rozhodování decision flow: lists situation, records A/B answer, calls Intervals Mark done, and updates votes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intervals-arena-dec-'));
  const today = new Date().toISOString().slice(0, 10);
  let markedPayload = null;

  const mockSyncFn = async () => ({
    athleteId: 'i7777',
    profileName: 'Honza Polo',
    activities: [],
    wellness: [],
    events: [
      {
        id: '123456',
        date: today,
        category: 'WORKOUT',
        type: 'Other',
        name: 'Rozhodování #3: Střelba vs přihrávka',
        description: 'A) Střílet\nB) Nahrát na křídlo',
        layer: 'other',
        moving_time: 900,
        icu_training_load: 15,
        paired_activity_id: null,
      },
    ],
    omittedStravaCount: 0,
  });

  const mockMarkFn = async (args) => {
    markedPayload = args;
    return { activityId: 'act-marked-1', date: today };
  };

  const { server } = createArenaServer({
    dataDir: tmpDir,
    syncFn: mockSyncFn,
    markDecisionFn: mockMarkFn,
    remotePersistence: null,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Taktika', code: 'TAKT-1' }),
    });

    const joinRes = await fetch(`${baseUrl}/api/rooms/TAKT-1/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'api',
        name: 'Honza',
        capNumber: '7',
        color: '#0EA5E9',
        athleteId: '0',
        apiKey: 'secret_dec_key',
      }),
    });
    const joined = await joinRes.json();

    const race1 = await (await fetch(`${baseUrl}/api/rooms/TAKT-1/race?layer=all&period=7d`)).json();
    assert.equal(race1.decisions.length, 1);
    assert.equal(race1.decisions[0].name, 'Rozhodování #3: Střelba vs přihrávka');
    assert.equal(race1.decisions[0].totalVotes, 0);

    const ansRes = await fetch(`${baseUrl}/api/rooms/TAKT-1/decisions/answer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-player-token': joined.playerToken,
      },
      body: JSON.stringify({
        decisionKey: race1.decisions[0].key,
        playerId: joined.player.id,
        choice: 'B',
        reason: 'Křídlo je úplně volné u tyče.',
        syncToIntervals: true,
        eventMeta: race1.decisions[0].playerEvents[joined.player.id],
      }),
    });
    assert.equal(ansRes.status, 200);
    const ansJson = await ansRes.json();
    assert.equal(ansJson.syncedToIntervals, true);
    assert.equal(markedPayload.choice, 'B');
    assert.equal(markedPayload.apiKey, 'secret_dec_key');

    const race2 = await (await fetch(`${baseUrl}/api/rooms/TAKT-1/race?layer=all&period=7d`)).json();
    assert.equal(race2.decisions[0].votesB, 1);
    assert.equal(race2.decisions[0].answers[0].reason, 'Křídlo je úplně volné u tyče.');
    assert.equal(race2.standings[0].questStats.completed, 1);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Followed team mode: lists followed athletes, imports checked players via 1 API key, syncs answers & bonuses read-only, and blocks web write-back without personal API', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intervals-arena-followed-'));
  const today = new Date().toISOString().slice(0, 10);
  let postedComment = null;

  const mockFetchFollowedFn = async ({ apiKey }) => {
    assert.equal(apiKey, 'captain_api_key_777');
    return [
      { athleteId: 'i100', name: 'Suk (já)', isSelf: true },
      { athleteId: 'i200', name: 'Tereza', isSelf: false },
    ];
  };

  const mockSyncFn = async ({ athleteId, apiKey }) => {
    assert.equal(apiKey, 'captain_api_key_777');
    return {
      athleteId,
      profileName: athleteId === 'i100' ? 'Suk' : 'Tereza',
      activities: [
        {
          id: `real-act-${athleteId}`,
          date: today,
          type: 'Other',
          name: 'Rozhodování | Obrana',
          description: athleteId === 'i200' ? 'Moje volba: B, protože zóna pokryje střed.' : '',
          layer: 'other',
          moving_time: 480,
          distance: 0,
          icu_training_load: 15,
        },
      ],
      wellness: [],
      events: [
        {
          id: `ev-${athleteId}`,
          date: today,
          category: 'WORKOUT',
          type: 'Other',
          name: 'Rozhodování | Obrana',
          description: 'A) Presink\nB) Zóna',
          layer: 'other',
          moving_time: 480,
          icu_training_load: 15,
        },
      ],
      omittedStravaCount: 0,
    };
  };

  const mockPostMessageFn = async (args) => {
    postedComment = args;
    return { ok: true };
  };

  const { server } = createArenaServer({
    dataDir: tmpDir,
    fetchFollowedFn: mockFetchFollowedFn,
    syncFn: mockSyncFn,
    postMessageFn: mockPostMessageFn,
    remotePersistence: null,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Load followed athletes list
    const folRes = await fetch(`${baseUrl}/api/intervals/followed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'captain_api_key_777' }),
    });
    assert.equal(folRes.status, 200);
    const folJson = await folRes.json();
    assert.equal(folJson.athletes.length, 2);

    // 2. Create room importing checked followed athletes
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'CZE MU18',
        code: 'MU18-1',
        teamApiKey: 'captain_api_key_777',
        selectedAthletes: folJson.athletes,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.importedCount, 2);

    // 3. Race payload never leaks team API key, shows Tereza's synced Intervals answer & quest bonus
    const raceText = await (await fetch(`${baseUrl}/api/rooms/MU18-1/race?layer=all&period=7d`)).text();
    assert.equal(raceText.includes('captain_api_key_777'), false);
    const race = JSON.parse(raceText);
    assert.equal(race.standings.length, 2);

    const tereza = race.standings.find((p) => p.name.includes('Tereza'));
    assert.equal(tereza.questStats.completed, 1);
    assert.ok(tereza.questStats.bonusLoad > 0);
    const dec = race.decisions[0];
    assert.equal(dec.votesB, 1);
    assert.equal(dec.answers.some((a) => a.playerId === tereza.id && a.choice === 'B'), true);

    // 4. Sync refreshes both followed players using room team key
    const syncJson = await (await fetch(`${baseUrl}/api/rooms/MU18-1/sync`, { method: 'POST' })).json();
    assert.equal(syncJson.syncedCount, 2);

    // 5. Followed player WITHOUT personal API key cannot write to Intervals via web endpoint (403)
    const ansRes = await fetch(`${baseUrl}/api/rooms/MU18-1/decisions/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decisionKey: dec.key,
        playerId: tereza.id,
        choice: 'A',
        reason: 'Pokus o zápis bez osobního API.',
        syncToIntervals: true,
        eventMeta: dec.playerEvents[tereza.id],
      }),
    });
    assert.equal(ansRes.status, 403);
    assert.equal(postedComment, null);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Room & player management: hide/unhide vs admin-only delete, admin verify by API key, add followed players, and delete room', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intervals-arena-mgmt-'));
  const mockFetchFollowedFn = async ({ apiKey }) => {
    assert.equal(apiKey, 'team_key_123');
    return [
      { athleteId: 'i200', name: 'Karel', isSelf: false },
      { athleteId: 'i300', name: 'Eva', isSelf: false },
    ];
  };
  const mockSyncFn = async ({ athleteId }) => ({
    athleteId: athleteId === '0' ? 'i500' : athleteId,
    profileName: athleteId === 'i200' ? 'Karel' : athleteId === 'i300' ? 'Eva' : 'Petr',
    activities: [],
    wellness: [],
    events: [],
    omittedStravaCount: 0,
  });

  const { server } = createArenaServer({
    dataDir: tmpDir,
    fetchFollowedFn: mockFetchFollowedFn,
    syncFn: mockSyncFn,
    remotePersistence: null,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Create room with team API key -> creator gets roomAdminToken
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Testovací liga',
        code: 'MGMT-1',
        teamApiKey: 'team_key_123',
        selectedAthletes: [{ athleteId: 'i200', name: 'Karel' }],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.ok(created.roomAdminToken);
    assert.equal(created.room.hasTeamApiKey, true);

    // 2. Also join an API player
    const joinRes = await fetch(`${baseUrl}/api/rooms/MGMT-1/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'api', name: 'Petr', athleteId: '0', apiKey: 'personal_key_456' }),
    });
    assert.equal(joinRes.status, 201);
    const joined = await joinRes.json();

    const race1 = await (await fetch(`${baseUrl}/api/rooms/MGMT-1/race`)).json();
    assert.equal(race1.standings.length, 2);
    const karel = race1.standings.find((p) => p.name === 'Karel');

    // 3. Unauthorized hide fails (403); admin can hide & unhide Karel
    const unauthHide = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hidden: true }),
    });
    assert.equal(unauthHide.status, 403);

    const hideRes = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-room-admin-token': created.roomAdminToken,
      },
      body: JSON.stringify({ hidden: true }),
    });
    assert.equal(hideRes.status, 200);

    const raceHidden = await (await fetch(`${baseUrl}/api/rooms/MGMT-1/race`)).json();
    assert.equal(raceHidden.standings.length, 1);
    assert.equal(raceHidden.hiddenPlayers.length, 1);

    const unhideRes = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-room-admin-token': created.roomAdminToken,
      },
      body: JSON.stringify({ hidden: false }),
    });
    assert.equal(unhideRes.status, 200);

    // 4. Non-admin CANNOT permanently delete followed player Karel or delete the room
    const unauthDelFollowed = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'DELETE',
    });
    assert.equal(unauthDelFollowed.status, 403);

    const unauthDelRoom = await fetch(`${baseUrl}/api/rooms/MGMT-1`, { method: 'DELETE' });
    assert.equal(unauthDelRoom.status, 403);

    // 5. Admin verifies on a second device via team API key (issues a fresh hashed token while keeping first valid)
    const badVerify = await fetch(`${baseUrl}/api/rooms/MGMT-1/admin/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'wrong_key' }),
    });
    assert.equal(badVerify.status, 400);

    const okVerify = await fetch(`${baseUrl}/api/rooms/MGMT-1/admin/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'team_key_123' }),
    });
    assert.equal(okVerify.status, 200);
    const verified = await okVerify.json();
    assert.ok(verified.roomAdminToken);
    assert.notEqual(verified.roomAdminToken, created.roomAdminToken);

    // Plaintext tokens must never be persisted on disk
    const dbRaw = fs.readFileSync(path.join(tmpDir, 'db.json'), 'utf8');
    assert.equal(dbRaw.includes(created.roomAdminToken), false);
    assert.equal(dbRaw.includes(verified.roomAdminToken), false);
    assert.equal(dbRaw.includes(joined.playerToken), false);

    // Both admin devices remain authenticated
    const firstAdminCheck = await fetch(`${baseUrl}/api/rooms/MGMT-1/admin/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-room-admin-token': created.roomAdminToken },
      body: JSON.stringify({}),
    });
    assert.equal(firstAdminCheck.status, 200);

    // 6. Admin lists followed athletes (with inRoom flags) and adds Eva
    const adminFolRes = await fetch(`${baseUrl}/api/rooms/MGMT-1/admin/followed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-room-admin-token': verified.roomAdminToken },
      body: JSON.stringify({}),
    });
    assert.equal(adminFolRes.status, 200);
    const adminFol = await adminFolRes.json();
    assert.equal(adminFol.athletes.find((a) => a.athleteId === 'i200').inRoom, true);
    assert.equal(adminFol.athletes.find((a) => a.athleteId === 'i300').inRoom, false);

    const addEvaRes = await fetch(`${baseUrl}/api/rooms/MGMT-1/admin/players`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-room-admin-token': verified.roomAdminToken },
      body: JSON.stringify({ selectedAthletes: [{ athleteId: 'i300', name: 'Eva' }] }),
    });
    assert.equal(addEvaRes.status, 200);
    const raceWithEva = await (await fetch(`${baseUrl}/api/rooms/MGMT-1/race`)).json();
    assert.equal(raceWithEva.standings.length, 3);

    // 7. Admin permanently deletes Karel -> gone from BOTH standings and hiddenPlayers (cannot be unhidden by others)
    const delKarelAdmin = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'DELETE',
      headers: { 'x-room-admin-token': verified.roomAdminToken },
    });
    assert.equal(delKarelAdmin.status, 200);

    const raceAfterDel = await (await fetch(`${baseUrl}/api/rooms/MGMT-1/race`)).json();
    assert.equal(raceAfterDel.standings.some((p) => p.id === karel.id), false);
    assert.equal(raceAfterDel.hiddenPlayers.some((p) => p.id === karel.id), false);

    // 8. Admin deletes API player Petr too
    const delPetrAdmin = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${joined.player.id}`, {
      method: 'DELETE',
      headers: { 'x-room-admin-token': verified.roomAdminToken },
    });
    assert.equal(delPetrAdmin.status, 200);

    // 9. Deleting DEMO-POLO is rejected with 400
    const delDemo = await fetch(`${baseUrl}/api/rooms/DEMO-POLO`, { method: 'DELETE' });
    assert.equal(delDemo.status, 400);

    // 10. Admin deletes custom room MGMT-1 -> room is gone
    const delRoom = await fetch(`${baseUrl}/api/rooms/MGMT-1`, {
      method: 'DELETE',
      headers: { 'x-room-admin-token': verified.roomAdminToken },
    });
    assert.equal(delRoom.status, 200);
    const afterDel = await fetch(`${baseUrl}/api/rooms/MGMT-1/race`);
    assert.equal(afterDel.status, 404);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POST /api/rooms/:code/sync supports batched playerIds and skipGpsPrefetch without losing players', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-batch-sync-'));
  const syncedAthleteIds = [];
  let gpsCalls = 0;

  const mockSyncFn = async ({ athleteId }) => {
    syncedAthleteIds.push(athleteId);
    return {
      athleteId,
      profileName: `Hráč ${athleteId}`,
      activities: [
        {
          id: `act-${athleteId}-1`,
          date: new Date().toISOString().slice(0, 10),
          type: 'Kayaking',
          name: 'Kanoepolo trénink',
          layer: 'water',
          moving_time: 3600,
          distance: 5000,
          icu_training_load: 65,
          average_heartrate: 150,
        },
      ],
      wellness: [{ id: new Date().toISOString().slice(0, 10), ctl: 55, atl: 50 }],
      events: [],
      omittedStravaCount: 0,
    };
  };

  const mockFetchMapFn = async () => {
    gpsCalls += 1;
    return null;
  };

  const { server } = createArenaServer({
    dataDir: tmpDir,
    syncFn: mockSyncFn,
    fetchMapFn: mockFetchMapFn,
    remotePersistence: null,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Batch Team',
        code: 'BATCH-1',
        teamApiKey: 'team_key_batch',
        selectedAthletes: [
          { athleteId: 'i1', name: 'A' },
          { athleteId: 'i2', name: 'B' },
          { athleteId: 'i3', name: 'C' },
          { athleteId: 'i4', name: 'D' },
          { athleteId: 'i5', name: 'E' },
        ],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.importedCount, 5);

    const race = await (await fetch(`${baseUrl}/api/rooms/BATCH-1/race`)).json();
    assert.equal(race.standings.length, 5);

    syncedAthleteIds.length = 0;
    gpsCalls = 0;

    // Batch 1: first 2 players with skipGpsPrefetch: true
    const batch1Ids = race.standings.slice(0, 2).map((p) => p.id);
    const sync1 = await fetch(`${baseUrl}/api/rooms/BATCH-1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerIds: batch1Ids, skipGpsPrefetch: true }),
    });
    assert.equal(sync1.status, 200);
    const s1 = await sync1.json();
    assert.equal(s1.syncedCount, 2);
    assert.equal(gpsCalls, 0);

    // Batch 2: remaining 3 players with skipGpsPrefetch: false
    const batch2Ids = race.standings.slice(2).map((p) => p.id);
    const sync2 = await fetch(`${baseUrl}/api/rooms/BATCH-1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerIds: batch2Ids, skipGpsPrefetch: false }),
    });
    assert.equal(sync2.status, 200);
    const s2 = await sync2.json();
    assert.equal(s2.syncedCount, 3);
    assert.equal(syncedAthleteIds.length, 5);
    assert.ok(gpsCalls > 0);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});




