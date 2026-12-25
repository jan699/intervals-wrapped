import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeTrackBounds,
  decodePolyline,
  encodePolyline,
  parseGpxXml,
  simplifyTrack,
} from '../server/gpx.js';
import { createArenaServer } from '../server/index.js';

const SAMPLE_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="IntervalsArenaTest">
  <trk>
    <name>Jizerská běžky klasika</name>
    <type>NordicSki</type>
    <trkseg>
      <trkpt lat="50.79320" lon="15.14450"><time>2026-12-20T09:00:00Z</time></trkpt>
      <trkpt lat="50.80580" lon="15.15400"><time>2026-12-20T09:15:00Z</time></trkpt>
      <trkpt lat="50.81650" lon="15.16650"><time>2026-12-20T09:30:00Z</time></trkpt>
      <trkpt lat="50.82400" lon="15.19200"><time>2026-12-20T09:45:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;

test('gpx.js simplifies tracks, roundtrips encoded polylines, and parses GPX XML accurately', () => {
  const pts = [
    [50.1165, 14.4142],
    [50.1159, 14.4178],
    [50.1152, 14.4225],
    [50.1144, 14.4268],
  ];
  const encoded = encodePolyline(pts);
  assert.ok(encoded.length > 5);
  const decoded = decodePolyline(encoded);
  assert.equal(decoded.length, pts.length);
  for (let i = 0; i < pts.length; i += 1) {
    assert.ok(Math.abs(decoded[i][0] - pts[i][0]) < 0.00002);
    assert.ok(Math.abs(decoded[i][1] - pts[i][1]) < 0.00002);
  }

  const simplified = simplifyTrack(pts, { toleranceDeg: 0.00001, maxPoints: 10 });
  assert.ok(simplified.length >= 2);
  const bounds = computeTrackBounds(simplified);
  assert.equal(bounds.length, 4);
  assert.ok(bounds[0] <= bounds[2]);
  assert.ok(bounds[1] <= bounds[3]);

  const parsed = parseGpxXml(SAMPLE_GPX, 'test.gpx');
  assert.equal(parsed.date, '2026-12-20');
  assert.equal(parsed.layer, 'nordic');
  assert.equal(parsed.moving_time, 2700);
  assert.ok(parsed.distance > 4000);
  assert.ok(parsed.polyline.length > 5);
  assert.equal(parsed.gpsSource, 'gpx');
});

test('GPS map API flow: demo map, Intervals GPS sync, manual GPX upload, and Mapy.com proxy validation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-gps-test-'));
  const today = new Date().toISOString().slice(0, 10);

  const mockSyncFn = async ({ athleteId }) => ({
    athleteId: athleteId || 'i777',
    profileName: 'GPS Hráč',
    activities: [
      {
        id: 'act-water-1',
        date: today,
        type: 'Kayaking',
        name: 'Vltava sprint',
        layer: 'water',
        moving_time: 3600,
        distance: 8500,
        icu_training_load: 72,
      },
      {
        id: 'act-indoor-1',
        date: today,
        type: 'VirtualRide',
        name: 'Zwift',
        layer: 'cycling',
        moving_time: 3600,
        distance: 32000,
        icu_training_load: 70,
      },
      {
        id: 'act-strava-1',
        date: today,
        source: 'STRAVA',
        type: 'Run',
        name: 'Strava běh',
        layer: 'running',
        moving_time: 2400,
        distance: 8000,
        icu_training_load: 50,
      },
    ],
    wellness: [],
    events: [],
    omittedStravaCount: 0,
  });

  const fetchedIds = [];
  const mockFetchMapFn = async ({ activityId }) => {
    fetchedIds.push(activityId);
    const pts = [
      [50.1165, 14.4142],
      [50.1152, 14.4225],
      [50.1137, 14.431],
    ];
    return {
      polyline: encodePolyline(pts),
      bounds: computeTrackBounds(pts),
    };
  };

  const { server } = createArenaServer({
    dataDir: tmpDir,
    syncFn: mockSyncFn,
    fetchMapFn: mockFetchMapFn,
    remotePersistence: null,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. DEMO-POLO immediately serves realistic GPS tracks
    const demoMapRes = await fetch(`${baseUrl}/api/rooms/DEMO-POLO/map?layer=all&period=90d`);
    assert.equal(demoMapRes.status, 200);
    const demoMap = await demoMapRes.json();
    assert.ok(demoMap.tracksCount > 10);
    assert.equal(demoMap.pendingGpsCount, 0);

    // 2. Create room + join player with API key
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'GPS Tým', code: 'GPS-TEST' }),
    });
    assert.equal(createRes.status, 201);

    const joinRes = await fetch(`${baseUrl}/api/rooms/GPS-TEST/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'GPS Hráč',
        capNumber: '5',
        color: '#0EA5E9',
        athleteId: 'i777',
        apiKey: 'secret-key-123',
      }),
    });
    assert.equal(joinRes.status, 201);
    const joinData = await joinRes.json();
    const playerId = joinData.player.id;

    // 3. Before map sync: 1 outdoor GPS candidate pending (indoor VirtualRide & STRAVA skipped!)
    const preMap = await (await fetch(`${baseUrl}/api/rooms/GPS-TEST/map?layer=all&period=30d`)).json();
    assert.equal(preMap.tracksCount, 0);
    assert.equal(preMap.pendingGpsCount, 1);

    // 4. POST /map/sync fetches only act-water-1
    const syncRes = await fetch(`${baseUrl}/api/rooms/GPS-TEST/map/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(syncRes.status, 200);
    const syncData = await syncRes.json();
    assert.equal(syncData.checkedCount, 1);
    assert.equal(syncData.withGpsCount, 1);
    assert.equal(syncData.remainingCount, 0);
    assert.deepEqual(fetchedIds, ['act-water-1']);

    // 5. Upload manual GPX file: unauthorized rejected (403), authorized accepted & deduped
    const unauthGpx = await fetch(`${baseUrl}/api/rooms/GPS-TEST/players/${playerId}/gpx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        files: [{ filename: 'jizerky.gpx', content: SAMPLE_GPX }],
      }),
    });
    assert.equal(unauthGpx.status, 403);

    const gpxRes1 = await fetch(`${baseUrl}/api/rooms/GPS-TEST/players/${playerId}/gpx`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-player-token': joinData.playerToken,
      },
      body: JSON.stringify({
        files: [{ filename: 'jizerky.gpx', content: SAMPLE_GPX }],
      }),
    });
    assert.equal(gpxRes1.status, 200);
    const gpxData1 = await gpxRes1.json();
    assert.equal(gpxData1.addedCount, 1);

    const gpxRes2 = await fetch(`${baseUrl}/api/rooms/GPS-TEST/players/${playerId}/gpx`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-player-token': joinData.playerToken,
      },
      body: JSON.stringify({
        files: [{ filename: 'jizerky.gpx', content: SAMPLE_GPX }],
      }),
    });
    const gpxData2 = await gpxRes2.json();
    assert.equal(gpxData2.addedCount, 0); // deduplicated

    // 6. Regular Intervals /sync preserves BOTH cached GPS polyline AND uploaded GPX!
    const regularSync = await fetch(`${baseUrl}/api/rooms/GPS-TEST/sync`, { method: 'POST' });
    assert.equal(regularSync.status, 200);

    const postMap = await (await fetch(`${baseUrl}/api/rooms/GPS-TEST/map?layer=all&period=season`)).json();
    assert.equal(postMap.tracksCount, 2);
    assert.equal(postMap.pendingGpsCount, 0);

    // 7. Mapy.com proxy validation
    const badMapset = await fetch(`${baseUrl}/api/maptiles/mapy/invalid/10/550/345`);
    assert.equal(badMapset.status, 400);
    const badZoom = await fetch(`${baseUrl}/api/maptiles/mapy/outdoor/25/0/0`);
    assert.equal(badZoom.status, 400);
    const badCoord = await fetch(`${baseUrl}/api/maptiles/mapy/outdoor/2/99/0`);
    assert.equal(badCoord.status, 400);
    if (!process.env.MAPY_API_KEY) {
      const noKeyRes = await fetch(`${baseUrl}/api/maptiles/mapy/outdoor/10/550/345`);
      assert.equal(noKeyRes.status, 503);
    }
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GPS map/sync runs round-robin across all players within period and regular /sync auto-prefetches newest GPS', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-gps-rr-'));
  const now = new Date();
  const isoDaysAgo = (d) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() - d);
    return dt.toISOString().slice(0, 10);
  };

  const mockSyncFn = async ({ athleteId }) => {
    if (athleteId === 'iA') {
      return {
        athleteId: 'iA',
        profileName: 'Hráč A',
        activities: [
          { id: 'a-recent-1', date: isoDaysAgo(1), type: 'Kayaking', name: 'A1', layer: 'water', moving_time: 3600, distance: 6000, icu_training_load: 60 },
          { id: 'a-recent-2', date: isoDaysAgo(3), type: 'Kayaking', name: 'A2', layer: 'water', moving_time: 3600, distance: 6000, icu_training_load: 60 },
          { id: 'a-old-60', date: isoDaysAgo(60), type: 'Kayaking', name: 'A60', layer: 'water', moving_time: 3600, distance: 6000, icu_training_load: 60 },
        ],
        wellness: [],
        events: [],
        omittedStravaCount: 0,
      };
    }
    return {
      athleteId: 'iB',
      profileName: 'Hráč B',
      activities: [
        { id: 'b-recent-1', date: isoDaysAgo(2), type: 'Ride', name: 'B1', layer: 'cycling', moving_time: 3600, distance: 28000, icu_training_load: 70 },
        { id: 'b-recent-2', date: isoDaysAgo(4), type: 'Ride', name: 'B2', layer: 'cycling', moving_time: 3600, distance: 28000, icu_training_load: 70 },
      ],
      wellness: [],
      events: [],
      omittedStravaCount: 0,
    };
  };

  const fetchedIds = [];
  const mockFetchMapFn = async ({ activityId }) => {
    fetchedIds.push(activityId);
    const pts = [
      [50.11, 14.41],
      [50.12, 14.42],
    ];
    return { polyline: encodePolyline(pts), bounds: computeTrackBounds(pts) };
  };

  const { server } = createArenaServer({
    dataDir: tmpDir,
    syncFn: mockSyncFn,
    fetchMapFn: mockFetchMapFn,
    remotePersistence: null,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'RR Tým', code: 'RR-GPS' }),
    });
    await fetch(`${baseUrl}/api/rooms/RR-GPS/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hráč A', athleteId: 'iA', apiKey: 'keyA' }),
    });
    await fetch(`${baseUrl}/api/rooms/RR-GPS/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hráč B', athleteId: 'iB', apiKey: 'keyB' }),
    });

    // Batch of 2 with period=30d MUST pick 1 from A and 1 from B (round-robin!) and ignore 60d old activity
    const r1 = await (
      await fetch(`${baseUrl}/api/rooms/RR-GPS/map/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period: '30d', layer: 'all', maxBatch: 2 }),
      })
    ).json();
    assert.equal(r1.checkedCount, 2);
    assert.equal(r1.withGpsCount, 2);
    assert.equal(r1.remainingCount, 2); // only a-recent-2 & b-recent-2 remain in 30d!
    assert.deepEqual([...fetchedIds].sort(), ['a-recent-1', 'b-recent-1']);

    // Regular /sync automatically pre-fetches the remaining 2 newest 30d GPS tracks
    const regSync = await (
      await fetch(`${baseUrl}/api/rooms/RR-GPS/sync`, { method: 'POST' })
    ).json();
    assert.equal(regSync.gpsTracksFetched, 2);

    // 60-day-old activity is still pending when viewing 90d
    const map90 = await (await fetch(`${baseUrl}/api/rooms/RR-GPS/map?layer=all&period=90d`)).json();
    assert.equal(map90.tracksCount, 4);
    assert.equal(map90.pendingGpsCount, 1);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

