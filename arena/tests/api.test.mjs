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

test('Followed team mode: lists followed athletes, imports checked players via 1 API key, syncs, and posts decision comment', async () => {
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
          description: '',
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

    // 3. Race payload never leaks team API key
    const raceText = await (await fetch(`${baseUrl}/api/rooms/MU18-1/race?layer=all&period=7d`)).text();
    assert.equal(raceText.includes('captain_api_key_777'), false);
    const race = JSON.parse(raceText);
    assert.equal(race.standings.length, 2);

    // 4. Sync refreshes both followed players using room team key
    const syncJson = await (await fetch(`${baseUrl}/api/rooms/MU18-1/sync`, { method: 'POST' })).json();
    assert.equal(syncJson.syncedCount, 2);

    // 5. Followed player answers Rozhodování -> posts comment on their existing activity via team key
    const tereza = race.standings.find((p) => p.name.includes('Tereza'));
    const dec = race.decisions[0];
    const ansRes = await fetch(`${baseUrl}/api/rooms/MU18-1/decisions/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decisionKey: dec.key,
        playerId: tereza.id,
        choice: 'B',
        reason: 'Zóna pokryje střed.',
        syncToIntervals: true,
        eventMeta: dec.playerEvents[tereza.id],
      }),
    });
    assert.equal(ansRes.status, 200);
    const ansJson = await ansRes.json();
    assert.equal(ansJson.syncedToIntervals, true);
    assert.equal(postedComment.activityId, 'real-act-i200');
    assert.ok(postedComment.text.includes('Volba: B'));
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Room & player management: hide/unhide player, delete followed & admin-owned players, and delete room', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intervals-arena-mgmt-'));
  const mockSyncFn = async ({ athleteId }) => ({
    athleteId: athleteId === '0' ? 'i500' : athleteId,
    profileName: athleteId === 'i200' ? 'Karel' : 'Petr',
    activities: [],
    wellness: [],
    events: [],
    omittedStravaCount: 0,
  });

  const { server } = createArenaServer({
    dataDir: tmpDir,
    syncFn: mockSyncFn,
    remotePersistence: null,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Create room with 1 followed player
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

    // 3. Hide Karel -> disappears from standings, appears in hiddenPlayers
    const hideRes = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hidden: true }),
    });
    assert.equal(hideRes.status, 200);

    const raceHidden = await (await fetch(`${baseUrl}/api/rooms/MGMT-1/race`)).json();
    assert.equal(raceHidden.standings.length, 1);
    assert.equal(raceHidden.hiddenPlayers.length, 1);
    assert.equal(raceHidden.hiddenPlayers[0].name, 'Karel');

    // 4. Unhide Karel -> back in standings
    const unhideRes = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hidden: false }),
    });
    assert.equal(unhideRes.status, 200);
    const raceUnhidden = await (await fetch(`${baseUrl}/api/rooms/MGMT-1/race`)).json();
    assert.equal(raceUnhidden.standings.length, 2);
    assert.equal(raceUnhidden.hiddenPlayers.length, 0);

    // 5. Delete followed player Karel without personal token -> succeeds
    const delFollowed = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${karel.id}`, {
      method: 'DELETE',
    });
    assert.equal(delFollowed.status, 200);

    // 6. Delete API player Petr using roomAdminToken -> succeeds
    const delByAdmin = await fetch(`${baseUrl}/api/rooms/MGMT-1/players/${joined.player.id}`, {
      method: 'DELETE',
      headers: { 'x-room-admin-token': created.roomAdminToken },
    });
    assert.equal(delByAdmin.status, 200);

    const raceEmpty = await (await fetch(`${baseUrl}/api/rooms/MGMT-1/race`)).json();
    assert.equal(raceEmpty.standings.length, 0);

    // 7. Deleting DEMO-POLO is rejected with 400
    const delDemo = await fetch(`${baseUrl}/api/rooms/DEMO-POLO`, { method: 'DELETE' });
    assert.equal(delDemo.status, 400);

    // 8. Deleting custom room MGMT-1 succeeds and room is gone
    const delRoom = await fetch(`${baseUrl}/api/rooms/MGMT-1`, { method: 'DELETE' });
    assert.equal(delRoom.status, 200);
    const afterDel = await fetch(`${baseUrl}/api/rooms/MGMT-1/race`);
    assert.equal(afterDel.status, 404);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});



