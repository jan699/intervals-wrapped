import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRaceSnapshot, classifySportLayer } from '../server/analytics.js';
import { parseIntervalsCsv } from '../server/intervals.js';

test('classifySportLayer maps canoe polo, cycling, strength, running, and nordic accurately', () => {
  assert.equal(classifySportLayer('Kayaking', 'Sprinty'), 'water');
  assert.equal(classifySportLayer('CanoePolo', 'Zápas'), 'water');
  assert.equal(classifySportLayer('Workout', 'Trénink kanoepolo v hale'), 'water');
  assert.equal(classifySportLayer('VirtualRide', 'Zwift Race'), 'cycling');
  assert.equal(classifySportLayer('GravelRide', 'Okruh'), 'cycling');
  assert.equal(classifySportLayer('WeightTraining', 'Bench & přítahy'), 'strength');
  assert.equal(classifySportLayer('Crossfit', 'HIIT'), 'strength');
  assert.equal(classifySportLayer('Run', 'Běh'), 'running');
  assert.equal(classifySportLayer('TrailRun', 'Lesní okruh'), 'running');
  assert.equal(classifySportLayer('Other', 'Ranní výklus'), 'running');
  assert.equal(classifySportLayer('NordicSki', 'Jizerská 50'), 'nordic');
  assert.equal(classifySportLayer('RollerSki', 'Kolečkové lyže'), 'nordic');
  assert.equal(classifySportLayer('Other', 'Běžky klasika na Bedřichově'), 'nordic');
  assert.equal(classifySportLayer('Workout', 'Běžkování skate 18 km'), 'nordic');
  assert.equal(classifySportLayer('Swim', 'Plavání'), 'other');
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

test('completed planned workouts award quest bonus in overall race and populate teamPlan', () => {
  const room = {
    code: 'QUEST-1',
    name: 'Quest Team',
    createdAt: '2026-01-01T00:00:00Z',
    players: [
      {
        id: 'p1',
        name: 'Bez Plánu',
        capNumber: '1',
        color: '#0EA5E9',
        activities: [
          { id: 'a1', date: '2026-05-02', type: 'Kayaking', name: 'Kajak', moving_time: 3600, distance: 8000, icu_training_load: 100 },
        ],
        wellness: [],
        events: [],
      },
      {
        id: 'p2',
        name: 'Plnič Questů',
        capNumber: '2',
        color: '#10B981',
        activities: [
          { id: 'a2', date: '2026-05-02', type: 'CanoePolo', name: 'Kanoepolo', moving_time: 3600, distance: 7000, icu_training_load: 90 },
        ],
        wellness: [],
        events: [
          { id: 'e1', date: '2026-05-02', category: 'WORKOUT', type: 'CanoePolo', name: 'Plán: Kanoepolo', moving_time: 3600, icu_training_load: 90, paired_activity_id: 'a2' },
          { id: 'e2', date: '2026-05-05', category: 'RACE_A', type: 'CanoePolo', name: 'Turnaj Praha', moving_time: 5400, icu_training_load: 110, paired_activity_id: null },
        ],
      },
    ],
  };

  // In water layer (no quest bonus), p1 (100) leads p2 (90)
  const waterSnap = buildRaceSnapshot(room, {
    layer: 'water',
    metric: 'load',
    period: '7d',
    referenceDate: '2026-05-03',
  });
  assert.equal(waterSnap.standings[0].id, 'p1');
  assert.equal(waterSnap.standings[0].score, 100);
  assert.equal(waterSnap.standings[1].score, 90);

  // In overall race ('all'), p2 gets +23 TSS quest bonus (25% of 90) -> 113 TSS, overtaking p1!
  const allSnap = buildRaceSnapshot(room, {
    layer: 'all',
    metric: 'load',
    period: '7d',
    referenceDate: '2026-05-03',
  });
  assert.equal(allSnap.standings[0].id, 'p2');
  assert.equal(allSnap.standings[0].score, 113);
  assert.equal(allSnap.standings[0].questStats.completed, 1);
  assert.equal(allSnap.standings[0].questStats.bonusLoad, 23);

  // Upcoming tournament appears in teamPlan
  assert.equal(allSnap.teamPlan.length, 1);
  assert.equal(allSnap.teamPlan[0].name, 'Turnaj Praha');
  assert.equal(allSnap.teamPlan[0].rewardLoad, 50);
  assert.equal(allSnap.teamPlan[0].isRace, true);
});

test('classifySportLayer recognizes Czech stretching, strength without diacritics, and custom descriptions', () => {
  assert.equal(classifySportLayer('Other', 'Večerní protahování'), 'strength');
  assert.equal(classifySportLayer('Other', 'Ranní strečink', 'ramena a záda'), 'strength');
  assert.equal(classifySportLayer('Other', 'Trénink doma', 'shyby, kliky a core'), 'strength');
  assert.equal(classifySportLayer('Other', 'Sila horni casti'), 'strength');
  assert.equal(classifySportLayer('Other', 'Kompenzační cvičení'), 'strength');
});

test('Rozhodování situations beyond 14 days are included and Kontrola až po vlastní odpovědi is split out', () => {
  const room = {
    code: 'CZE-1',
    name: 'CZE MU18',
    createdAt: '2026-01-01T00:00:00Z',
    players: [
      {
        id: 'p1',
        name: 'Suk',
        capNumber: '7',
        color: '#0EA5E9',
        activities: [],
        wellness: [],
        events: [
          {
            id: '999',
            date: '2026-12-10',
            category: 'WORKOUT',
            type: 'Other',
            name: 'Rozhodování | Zakončení a zajištění',
            description:
              'Modelová situace: Spoluhráč střílí. Volba: A: dorážka. B: chráníš střed. Kontrola až po vlastní odpovědi: B zachovává zajištění.\n\nRozhodnutí\n- 1m Přečti situaci',
            moving_time: 480,
            icu_training_load: 0,
          },
        ],
      },
    ],
  };

  const snap = buildRaceSnapshot(room, {
    layer: 'all',
    metric: 'load',
    period: '30d',
    referenceDate: '2026-05-01',
  });

  assert.equal(snap.decisions.length, 1);
  assert.equal(snap.decisions[0].name, 'Rozhodování | Zakončení a zajištění');
  assert.equal(snap.decisions[0].coachControl, 'B zachovává zajištění.');
  assert.equal(snap.decisions[0].description.includes('B zachovává zajištění'), false);
  assert.equal(snap.decisions[0].description.includes('Modelová situace:'), true);
});

test('Intervals.icu Mark done answer strips repeated coach prompt and parses Moje volba: B', () => {
  const fullActivityDesc = `Moje volba: B, protože 2 na dorážku jsou navíc a je možné, že míč získá protihráč a nikdo by nezastavil Miguela v breaku.
Změna: Můžu, ale nechci jet dovnitř. Pokusím se nastavit na přihrávku ven, abychom mohli rozjet nový útok. Máme celých 30 a na shotclocku.
Pokyn spoluhráči: B: Mám záda.; změna: X, Přihraj ven.


Samostatně, bez videa. Smysl: rychle rozpoznat hrozbu a domluvit další akci.

Modelová situace: Spoluhráč střílí. Jiný hráč už jede na dorážku.
Volba: A: jedeš také na dorážku. B: chráníš střed.`;

  const room = {
    code: 'CZE-2',
    name: 'CZE MU18',
    createdAt: '2026-01-01T00:00:00Z',
    players: [
      {
        id: 'p1',
        name: 'Suk',
        capNumber: '7',
        color: '#0EA5E9',
        activities: [
          {
            id: 'act-dec-1',
            date: '2026-12-10',
            type: 'Other',
            name: 'Rozhodování | Zakončení a zajištění',
            description: fullActivityDesc,
            moving_time: 480,
          },
        ],
        wellness: [],
        events: [
          {
            id: '999',
            date: '2026-12-10',
            category: 'WORKOUT',
            type: 'Other',
            name: 'Rozhodování | Zakončení a zajištění',
            description: 'Samostatně, bez videa. Smysl: rychle rozpoznat hrozbu.\n\nModelová situace: Spoluhráč střílí.',
            moving_time: 480,
          },
        ],
      },
    ],
  };

  const snap = buildRaceSnapshot(room, {
    layer: 'all',
    metric: 'load',
    period: '30d',
    referenceDate: '2026-12-10',
  });

  assert.equal(snap.decisions.length, 1);
  assert.equal(snap.decisions[0].votesB, 1);
  assert.equal(snap.decisions[0].answers[0].choice, 'B');
  assert.equal(snap.decisions[0].answers[0].reason.includes('Miguela v breaku'), true);
  assert.equal(snap.decisions[0].answers[0].reason.includes('Samostatně, bez videa'), false);
  assert.equal(snap.decisions[0].answers[0].reason.includes('Modelová situace:'), false);
});

test('teammates moving the same Rozhodování to different days merge into ONE card with personal dates preserved', () => {
  const room = {
    code: 'MOVE-1',
    name: 'CZE MU18',
    createdAt: '2026-01-01T00:00:00Z',
    players: [
      {
        id: 'p1',
        name: 'Suk',
        capNumber: '7',
        color: '#0EA5E9',
        activities: [],
        wellness: [],
        events: [
          { id: '101', date: '2026-12-08', category: 'WORKOUT', type: 'Other', name: 'Rozhodování | Zakončení a zajištění', description: 'Situace...', moving_time: 480 },
        ],
      },
      {
        id: 'p2',
        name: 'Tereza',
        capNumber: '4',
        color: '#FF5A36',
        activities: [
          { id: 'act-2', date: '2026-12-10', type: 'Other', name: 'Rozhodování | Zakončení a zajištění', description: 'Moje volba: B, jistota vzadu.', moving_time: 480 },
        ],
        wellness: [],
        events: [
          { id: '102', date: '2026-12-10', category: 'WORKOUT', type: 'Other', name: 'Rozhodování | Zakončení a zajištění', description: 'Situace...', moving_time: 480 },
        ],
      },
      {
        id: 'p3',
        name: 'Ondřej',
        capNumber: '11',
        color: '#F59E0B',
        activities: [],
        wellness: [],
        events: [
          { id: '103', date: '2026-12-13', category: 'WORKOUT', type: 'Other', name: 'Rozhodování | Zakončení a zajištění', description: 'Situace...', moving_time: 480 },
        ],
      },
    ],
  };

  const snap = buildRaceSnapshot(room, {
    layer: 'all',
    metric: 'load',
    period: '30d',
    referenceDate: '2026-12-10',
  });

  // All 3 teammates' moved copies collapse into ONE single decision card
  assert.equal(snap.decisions.length, 1);
  assert.equal(snap.decisions[0].votesB, 1);
  // Each player's own personal event date is preserved for Intervals write-back
  assert.equal(snap.decisions[0].playerEvents.p1.date, '2026-12-08');
  assert.equal(snap.decisions[0].playerEvents.p2.date, '2026-12-10');
  assert.equal(snap.decisions[0].playerEvents.p3.date, '2026-12-13');
});

test('prepended player answer in Intervals.icu event description is stripped from question prompt', () => {
  const answeredEventDesc = [
    'Moje volba: B, protože 2 na dorážku jsou navíc a je možné, že míč získá protihráč a nikdo by nezastavil Miguela v breaku.',
    'Změna: Můžu, ale nechci jet dovnitř. Pokusím se nastavit na přihrávku ven.',
    'Pokyn spoluhráči: B: Mám záda.; změna: X, Přihraj ven.',
    '',
    '',
    'Samostatně, bez videa. Smysl: rychle rozpoznat hrozbu a domluvit další akci.',
    '',
    'Modelová situace: Spoluhráč střílí. Jiný hráč už jede na dorážku.',
    'Volba: A: jedeš také na dorážku. B: chráníš střed a cestu k vlastní brance.',
    'Kontrola až po vlastní odpovědi: B je správně.',
  ].join('\n');

  const room = {
    code: 'POLO-CLEAN',
    name: 'Kanoepolo',
    players: [
      {
        id: 'p1',
        name: 'Suk',
        capNumber: '7',
        color: '#0EA5E9',
        activities: [],
        wellness: [],
        events: [
          {
            id: 'ev1',
            date: '2026-12-10',
            category: 'WORKOUT',
            type: 'Other',
            name: 'Rozhodování | Zakončení a zajištění',
            description: answeredEventDesc,
            moving_time: 720,
          },
        ],
      },
    ],
  };

  const snap = buildRaceSnapshot(room, {
    layer: 'all',
    metric: 'load',
    period: '30d',
    referenceDate: '2026-12-10T12:00:00Z',
  });

  assert.equal(snap.decisions.length, 1);
  const dec = snap.decisions[0];
  assert.equal(dec.description.includes('Moje volba: B'), false);
  assert.equal(dec.description.includes('Miguela v breaku'), false);
  assert.equal(dec.description.startsWith('Samostatně, bez videa.'), true);
  assert.equal(dec.description.includes('Modelová situace: Spoluhráč střílí.'), true);
  assert.equal(dec.coachControl, 'B je správně.');
});

test('buildRaceSnapshot stats computes TSS curves over time and training buddies with optional km', () => {
  const room = {
    code: 'STATS-1',
    name: 'Stats Squad',
    createdAt: '2026-12-01T00:00:00Z',
    players: [
      {
        id: 'p1',
        name: 'Honza',
        capNumber: '1',
        color: '#0EA5E9',
        activities: [
          // Shared canoe polo at 18:00 (no km recorded by Honza!)
          {
            id: 'a1',
            date: '2026-12-10',
            start_date_local: '2026-12-10T18:00:00',
            type: 'CanoePolo',
            name: 'Polo hala',
            moving_time: 5400,
            distance: 0,
            icu_training_load: 80,
          },
          // Shared ride with km recorded by both
          {
            id: 'a2',
            date: '2026-12-12',
            start_date_local: '2026-12-12T09:30:00',
            type: 'Ride',
            name: 'Švih',
            moving_time: 7200,
            distance: 58000,
            icu_training_load: 110,
          },
          // Different time of day (morning run vs evening run by p2) -> should NOT match
          {
            id: 'a3',
            date: '2026-12-13',
            start_date_local: '2026-12-13T07:00:00',
            type: 'Run',
            name: 'Ranní běh',
            moving_time: 2400,
            distance: 8000,
            icu_training_load: 50,
          },
          // Rozhodování decision item -> should NOT count as shared training
          {
            id: 'a4',
            date: '2026-12-14',
            start_date_local: '2026-12-14T12:00:00',
            type: 'Other',
            name: 'Rozhodování | Taktika',
            moving_time: 600,
            distance: 0,
            icu_training_load: 0,
          },
          // Legacy workout without HH:MM timestamp -> fallback match on same day & duration
          {
            id: 'a5',
            date: '2026-12-15',
            type: 'WeightTraining',
            name: 'Posilovna',
            moving_time: 3600,
            distance: 0,
            icu_training_load: 45,
          },
        ],
      },
      {
        id: 'p2',
        name: 'Petr',
        capNumber: '4',
        color: '#EA580C',
        activities: [
          // Shared canoe polo at 18:10 (Petr had GPS on with 5.4 km, Honza 0 km -> MUST still match!)
          {
            id: 'b1',
            date: '2026-12-10',
            start_date_local: '2026-12-10T18:10:00',
            type: 'Kayaking',
            name: 'Kanoepolo trénink',
            moving_time: 5100,
            distance: 5400,
            icu_training_load: 76,
          },
          // Shared ride with similar km (56.5 km)
          {
            id: 'b2',
            date: '2026-12-12',
            start_date_local: '2026-12-12T09:20:00',
            type: 'Ride',
            name: 'Sobotní kolo',
            moving_time: 7000,
            distance: 56500,
            icu_training_load: 102,
          },
          // Evening run at 19:00 -> far from Honza's 07:00 run -> must NOT match
          {
            id: 'b3',
            date: '2026-12-13',
            start_date_local: '2026-12-13T19:00:00',
            type: 'Run',
            name: 'Večerní běh',
            moving_time: 2400,
            distance: 8000,
            icu_training_load: 48,
          },
          // Same Rozhodování -> ignored
          {
            id: 'b4',
            date: '2026-12-14',
            start_date_local: '2026-12-14T12:00:00',
            type: 'Other',
            name: 'Rozhodování | Taktika',
            moving_time: 600,
            distance: 0,
            icu_training_load: 0,
          },
          // Legacy gym without timestamp, similar duration (55 min vs 60 min) -> matches!
          {
            id: 'b5',
            date: '2026-12-15',
            type: 'WeightTraining',
            name: 'Činky',
            moving_time: 3300,
            distance: 0,
            icu_training_load: 42,
          },
        ],
      },
      {
        id: 'p3',
        name: 'Klára',
        capNumber: '9',
        color: '#10B981',
        activities: [
          // Ride at 09:30 same day as Honza & Petr, but wildly different distance (12 km vs 58 km) -> must NOT match
          {
            id: 'c1',
            date: '2026-12-12',
            start_date_local: '2026-12-12T09:30:00',
            type: 'Ride',
            name: 'Krátký výlet',
            moving_time: 6000,
            distance: 12000,
            icu_training_load: 40,
          },
        ],
      },
    ],
  };

  const snap = buildRaceSnapshot(room, {
    layer: 'all',
    metric: 'load',
    period: '7d',
    referenceDate: '2026-12-15T12:00:00Z',
  });

  // 1. TSS Curves check
  assert.ok(snap.stats?.tssCurves);
  assert.equal(snap.stats.tssCurves.dates.length, 7);
  const honzaSeries = snap.stats.tssCurves.series.find((s) => s.playerId === 'p1');
  assert.equal(honzaSeries.totalTss, 285); // 80 + 110 + 50 + 45
  assert.equal(honzaSeries.cumulativeTss.at(-1), 285);
  assert.equal(honzaSeries.rolling7dTss.at(-1), 285);

  // 2. Training Buddies check
  const buddies = snap.stats.trainingBuddies;
  assert.equal(buddies.pairs.length, 1);
  const topPair = buddies.pairs[0];
  assert.deepEqual([topPair.playerA.id, topPair.playerB.id].sort(), ['p1', 'p2']);
  // 3 shared sessions: canoe polo (no km on p1), ride (km matched), legacy gym (date+dur fallback)
  assert.equal(topPair.sharedCount, 3);
  assert.equal(topPair.exactTimeMatches, 2);
  assert.equal(topPair.distanceMatches, 1);
  assert.equal(buddies.perPlayer.length, 2);
});

test('buildRaceSnapshot stats computes formStatus (CTL/ATL/TSB) and heatmap with subtle planned workouts', () => {
  const room = {
    code: 'FORM-1',
    name: 'Form Squad',
    createdAt: '2026-12-01T00:00:00Z',
    players: [
      {
        id: 'f1',
        name: 'Svěží Jirka',
        capNumber: '3',
        color: '#0EA5E9',
        wellness: [
          { id: '2026-12-08', ctl: 50, atl: 52 },
          { id: '2026-12-15', ctl: 54, atl: 44 }, // TSB = +10 -> fresh, CTL +4 / 7d
        ],
        activities: [
          {
            id: 'fa1',
            date: '2026-12-14',
            type: 'CanoePolo',
            name: 'Zápas',
            moving_time: 3600,
            icu_training_load: 75,
          },
        ],
        events: [
          {
            id: 'fe1',
            date: '2026-12-18', // upcoming planned workout
            category: 'WORKOUT',
            type: 'Kayaking',
            name: 'Plán: Sprinty na vodě',
            icu_training_load: 65,
          },
          {
            id: 'fe2',
            date: '2026-12-20', // upcoming planned race
            category: 'RACE_A',
            type: 'CanoePolo',
            name: 'Zimní turnaj',
            icu_training_load: 120,
          },
          {
            id: 'fe3',
            date: '2026-12-19', // Rozhodování must NOT appear in physical heatmap
            category: 'WORKOUT',
            type: 'Other',
            name: 'Rozhodování | Obrana',
            icu_training_load: 0,
          },
        ],
      },
      {
        id: 'f2',
        name: 'Unavený Pavel',
        capNumber: '8',
        color: '#EA580C',
        wellness: [
          { id: '2026-12-08', ctl: 60, atl: 62 },
          { id: '2026-12-15', ctl: 62, atl: 92 }, // TSB = -30 -> fatigue
        ],
        activities: [],
        events: [],
      },
    ],
  };

  const snap = buildRaceSnapshot(room, {
    layer: 'all',
    metric: 'load',
    period: '30d',
    referenceDate: '2026-12-15T12:00:00Z',
  });

  // Form status check
  const form = snap.stats.formStatus;
  assert.equal(form.summary.fresh, 1);
  assert.equal(form.summary.fatigue, 1);
  const jirka = form.rows.find((r) => r.playerId === 'f1');
  const pavel = form.rows.find((r) => r.playerId === 'f2');
  assert.equal(jirka.tsb, 10);
  assert.equal(jirka.ctlDelta7d, 4);
  assert.equal(jirka.zone, 'fresh');
  assert.equal(pavel.tsb, -30);
  assert.equal(pavel.zone, 'fatigue');

  // Heatmap check
  const hm = snap.stats.heatmap;
  assert.equal(hm.today, '2026-12-15');
  assert.equal(hm.dates.length % 7, 0);
  assert.ok(hm.endDate >= '2026-12-29'); // includes +2 future weeks
  assert.equal(hm.byPlayer.f1['2026-12-14'].tss, 75);
  assert.equal(hm.byPlayer.f1['2026-12-18'].plannedCount, 1);
  assert.equal(hm.byPlayer.f1['2026-12-18'].tss, 0);
  assert.equal(hm.byPlayer.f1['2026-12-20'].hasRace, true);
  assert.equal(hm.byPlayer.f1['2026-12-19'], undefined); // Rozhodování excluded
});

