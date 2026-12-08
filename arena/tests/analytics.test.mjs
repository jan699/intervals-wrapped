import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRaceSnapshot, classifySportLayer } from '../server/analytics.js';
import { parseIntervalsCsv } from '../server/intervals.js';

test('classifySportLayer maps canoe polo, cycling, and strength accurately', () => {
  assert.equal(classifySportLayer('Kayaking', 'Sprinty'), 'water');
  assert.equal(classifySportLayer('CanoePolo', 'Zápas'), 'water');
  assert.equal(classifySportLayer('Workout', 'Trénink kanoepolo v hale'), 'water');
  assert.equal(classifySportLayer('VirtualRide', 'Zwift Race'), 'cycling');
  assert.equal(classifySportLayer('GravelRide', 'Okruh'), 'cycling');
  assert.equal(classifySportLayer('WeightTraining', 'Bench & přítahy'), 'strength');
  assert.equal(classifySportLayer('Crossfit', 'HIIT'), 'strength');
  assert.equal(classifySportLayer('Run', 'Běh'), 'other');
});

test('buildRaceSnapshot ranks players and detects overtakes day-by-day', () => {
  const room = {
    code: 'TEST-1',
    name: 'Test Team',
    createdAt: '2026-01-01T00:00:00Z',
    players: [
      {
        id: 'p1',
        name: 'Honza',
        capNumber: '1',
        color: '#0EA5E9',
        activities: [
          { date: '2026-05-01', type: 'Kayaking', name: 'Kajak', moving_time: 3600, distance: 8000, icu_training_load: 70 },
          { date: '2026-05-03', type: 'Ride', name: 'Kolo', moving_time: 3600, distance: 30000, icu_training_load: 80 },
        ],
        wellness: [{ id: '2026-05-03', ctl: 52, atl: 60 }],
      },
      {
        id: 'p2',
        name: 'Tereza',
        capNumber: '4',
        color: '#FF5A36',
        activities: [
          { date: '2026-05-01', type: 'Kayaking', name: 'Kajak', moving_time: 1800, distance: 4000, icu_training_load: 35 },
          { date: '2026-05-02', type: 'CanoePolo', name: 'Kanoepolo', moving_time: 5400, distance: 7000, icu_training_load: 95 },
        ],
        wellness: [{ id: '2026-05-03', ctl: 58, atl: 55 }],
      },
    ],
  };

  const snap = buildRaceSnapshot(room, {
    layer: 'water',
    metric: 'load',
    period: '7d',
    referenceDate: '2026-05-03',
  });

  assert.equal(snap.standings.length, 2);
  assert.equal(snap.standings[0].id, 'p2');
  assert.equal(snap.standings[0].score, 130);
  assert.equal(snap.standings[1].id, 'p1');
  assert.equal(snap.standings[1].score, 70);
  assert.equal(snap.standings[1].gapToLeader, 60);

  // Tereza overtook Honza on 2026-05-02
  const overtake = snap.overtakes.find((o) => o.playerId === 'p2' && o.toRank === 1);
  assert.ok(overtake, 'Expected overtake event when Tereza passed Honza');
  assert.equal(overtake.date, '2026-05-02');
});

test('parseIntervalsCsv extracts valid workouts and wellness CTL', () => {
  const csv = [
    'start_date_local,type,name,moving_time,distance,icu_training_load,icu_ctl,icu_atl',
    '2026-05-01T17:00:00,Kayaking,"Kanoepolo, trénink",4200,6500,72,48.5,54.2',
    '2026-05-02T09:00:00,WeightTraining,Posilovna,3600,0,55,49.1,55.0',
  ].join('\n');

  const parsed = parseIntervalsCsv(csv);
  assert.equal(parsed.activities.length, 2);
  assert.equal(parsed.activities[0].layer, 'water');
  assert.equal(parsed.activities[1].layer, 'strength');
  assert.equal(parsed.wellness.length, 2);
  assert.equal(parsed.wellness[1].ctl, 49.1);
});
