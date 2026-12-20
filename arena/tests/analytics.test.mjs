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






