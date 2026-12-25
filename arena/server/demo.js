import { classifySportLayer, formatIsoDate } from './analytics.js';
import { computeTrackBounds, encodePolyline } from './gpx.js';

const DEMO_GPS_ROUTES = {
  water: [
    // Vltava – Troja / Císařský ostrov canoe polo & kayak channel
    [
      [50.1165, 14.4142],
      [50.1159, 14.4178],
      [50.1152, 14.4225],
      [50.1144, 14.4268],
      [50.1137, 14.4310],
      [50.1142, 14.4342],
      [50.1151, 14.4295],
      [50.1158, 14.4235],
      [50.1166, 14.4172],
      [50.1165, 14.4142],
    ],
    // Vltava – Podolí / Vyšehrad / Císařská louka
    [
      [50.0568, 14.4136],
      [50.0525, 14.4128],
      [50.0472, 14.4119],
      [50.0418, 14.4098],
      [50.0365, 14.4075],
      [50.0422, 14.4105],
      [50.0490, 14.4126],
      [50.0568, 14.4136],
    ],
  ],
  cycling: [
    // Praha Podolí → Zbraslav → Dobřichovice → Karlštejn loop
    [
      [50.0555, 14.4165],
      [50.0340, 14.4060],
      [50.0040, 14.4005],
      [49.9720, 14.3910],
      [49.9510, 14.3540],
      [49.9355, 14.3020],
      [49.9300, 14.2480],
      [49.9385, 14.1885],
      [49.9610, 14.2190],
      [49.9870, 14.2740],
      [50.0120, 14.3390],
      [50.0410, 14.3870],
      [50.0555, 14.4165],
    ],
    // Troja → Klecany → Máslovice → Kralupy river gravel
    [
      [50.1168, 14.4145],
      [50.1320, 14.4010],
      [50.1510, 14.3945],
      [50.1760, 14.3850],
      [50.2030, 14.3690],
      [50.2145, 14.3980],
      [50.1840, 14.4210],
      [50.1520, 14.4280],
      [50.1168, 14.4145],
    ],
  ],
  running: [
    // Stromovka park loop
    [
      [50.1045, 14.4165],
      [50.1072, 14.4198],
      [50.1096, 14.4242],
      [50.1088, 14.4295],
      [50.1058, 14.4310],
      [50.1032, 14.4265],
      [50.1028, 14.4202],
      [50.1045, 14.4165],
    ],
    // Divoká Šárka trail
    [
      [50.0980, 14.3180],
      [50.1012, 14.3245],
      [50.1035, 14.3330],
      [50.1018, 14.3420],
      [50.0978, 14.3385],
      [50.0962, 14.3270],
      [50.0980, 14.3180],
    ],
  ],
  nordic: [
    // Jizerská magistrála – Bedřichov → Nová Louka → Kristiánov → Hřebínek
    [
      [50.7932, 15.1445],
      [50.8058, 15.1540],
      [50.8165, 15.1665],
      [50.8240, 15.1920],
      [50.8360, 15.2110],
      [50.8445, 15.1880],
      [50.8315, 15.1620],
      [50.8140, 15.1460],
      [50.7932, 15.1445],
    ],
  ],
};

function buildDemoGpsForLayer(layer, rand) {
  const pool = DEMO_GPS_ROUTES[layer];
  if (!pool || pool.length === 0) return null;
  const base = pool[Math.floor(rand() * pool.length)];
  const jitter = layer === 'water' ? 0.00028 : layer === 'running' ? 0.00035 : 0.00065;
  const pts = base.map(([lat, lon]) => [
    Math.round((lat + (rand() - 0.5) * jitter) * 1e5) / 1e5,
    Math.round((lon + (rand() - 0.5) * jitter) * 1e5) / 1e5,
  ]);
  return {
    polyline: encodePolyline(pts),
    bounds: computeTrackBounds(pts),
  };
}

/**
 * Deterministic PRNG (Mulberry32) so the demo room is realistic, lively,
 * and consistent across restarts while anchored to today's date.
 */
function mulberry32(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const DEMO_SQUAD = [
  {
    id: 'demo-jakub',
    name: 'Jakub "Kapitán"',
    capNumber: '7',
    color: '#0EA5E9',
    seed: 101,
    // Strong on water & canoe polo, steady strength
    waterRate: 0.48,
    cyclingRate: 0.16,
    strengthRate: 0.24,
    runRate: 0.08,
    intensityBias: 1.08,
    surgePhase: 0.2,
  },
  {
    id: 'demo-tereza',
    name: 'Tereza N.',
    capNumber: '4',
    color: '#FF5A36',
    seed: 202,
    // Huge late-month water + cycling engine (creates exciting overtakes!)
    waterRate: 0.42,
    cyclingRate: 0.34,
    strengthRate: 0.18,
    runRate: 0.12,
    intensityBias: 1.05,
    surgePhase: 0.72,
  },
  {
    id: 'demo-ondrej',
    name: 'Ondřej K.',
    capNumber: '11',
    color: '#F59E0B',
    seed: 303,
    // Gym monster & explosive canoe polo sprinter
    waterRate: 0.36,
    cyclingRate: 0.12,
    strengthRate: 0.44,
    runRate: 0.06,
    intensityBias: 1.02,
    surgePhase: 0.45,
  },
  {
    id: 'demo-klara',
    name: 'Klára B.',
    capNumber: '9',
    color: '#10B981',
    seed: 404,
    // Endurance machine: kayaking + road cycling + running
    waterRate: 0.40,
    cyclingRate: 0.30,
    strengthRate: 0.20,
    runRate: 0.16,
    intensityBias: 0.98,
    surgePhase: 0.58,
  },
  {
    id: 'demo-matej',
    name: 'Matěj S.',
    capNumber: '2',
    color: '#EC4899',
    seed: 505,
    // Consistent paddler with strong weekend blocks
    waterRate: 0.44,
    cyclingRate: 0.20,
    strengthRate: 0.26,
    runRate: 0.07,
    intensityBias: 0.92,
    surgePhase: 0.35,
  },
  {
    id: 'demo-filip',
    name: 'Filip V.',
    capNumber: '15',
    color: '#38BDF8',
    seed: 606,
    // Zwift & gravel specialist who also plays polo
    waterRate: 0.28,
    cyclingRate: 0.42,
    strengthRate: 0.18,
    runRate: 0.10,
    intensityBias: 0.96,
    surgePhase: 0.85,
  },
];

const WATER_WORKOUTS = [
  { type: 'CanoePolo', name: 'Kanoepolo – týmový trénink & hra', minMin: 75, maxMin: 110, kmPerHr: 5.8, loadPerHr: 64 },
  { type: 'Kayaking', name: 'Kajak sprinty 8×200 m + obraty', minMin: 55, maxMin: 80, kmPerHr: 7.4, loadPerHr: 74 },
  { type: 'Kayaking', name: 'Vytrvalostní pádlování po řece', minMin: 60, maxMin: 95, kmPerHr: 8.1, loadPerHr: 58 },
  { type: 'CanoePolo', name: 'Střelba na bránu & obranné bloky', minMin: 65, maxMin: 90, kmPerHr: 4.9, loadPerHr: 60 },
];

const CYCLING_WORKOUTS = [
  { type: 'Ride', name: 'Silniční vyjížďka – vytrvalost Z2', minMin: 75, maxMin: 145, kmPerHr: 29.5, loadPerHr: 56 },
  { type: 'VirtualRide', name: 'Zwift – Sweet Spot intervaly', minMin: 50, maxMin: 75, kmPerHr: 33.0, loadPerHr: 78 },
  { type: 'GravelRide', name: 'Gravel okruh kolem řeky', minMin: 65, maxMin: 115, kmPerHr: 23.5, loadPerHr: 62 },
];

const STRENGTH_WORKOUTS = [
  { type: 'WeightTraining', name: 'Síla horní poloviny & přítahy', minMin: 50, maxMin: 75, kmPerHr: 0, loadPerHr: 54 },
  { type: 'Crossfit', name: 'Výbušný kruhák pro kanoepolo', minMin: 45, maxMin: 65, kmPerHr: 0, loadPerHr: 70 },
  { type: 'Workout', name: 'Core, rotace trupu & mobilita ramen', minMin: 35, maxMin: 55, kmPerHr: 0, loadPerHr: 42 },
];

const RUN_WORKOUTS = [
  { type: 'Run', name: 'Tempový běh podél vody', minMin: 35, maxMin: 55, kmPerHr: 11.2, loadPerHr: 68 },
  { type: 'TrailRun', name: 'Lesní výběh na kondici', minMin: 45, maxMin: 70, kmPerHr: 9.8, loadPerHr: 64 },
];

const NORDIC_WORKOUTS = [
  { type: 'NordicSki', name: 'Běžky – klasika na horách', minMin: 60, maxMin: 105, kmPerHr: 13.5, loadPerHr: 66 },
  { type: 'NordicSki', name: 'Běžky – skate vytrvalost', minMin: 50, maxMin: 85, kmPerHr: 15.2, loadPerHr: 72 },
];

function formatStartTimestamp(dateStr, totalMinutes) {
  const clamped = Math.max(360, Math.min(22 * 60, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${dateStr}T${hh}:${mm}:00`;
}

export function createDemoRoom(referenceDate = new Date()) {
  const days = 95;
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  const players = DEMO_SQUAD.map((spec) => {
    const rand = mulberry32(spec.seed);
    const activities = [];
    const wellness = [];
    let ctl = 38 + rand() * 14;
    let atl = ctl;

    for (let offset = days; offset >= 0; offset -= 1) {
      const d = new Date(end);
      d.setDate(d.getDate() - offset);
      const dateStr = formatIsoDate(d);
      const dow = d.getDay();
      const progressRatio = (days - offset) / days;
      // Gentle sinusoidal training block wave so players overtake each other naturally
      const wave = 0.78 + 0.44 * Math.sin((progressRatio + spec.surgePhase) * Math.PI * 2.4);

      let dailyLoad = 0;

      const maybeAdd = (rate, list, baseStartMin) => {
        if (rand() < rate * wave) {
          const tpl = list[Math.floor(rand() * list.length)];
          const mins = tpl.minMin + rand() * (tpl.maxMin - tpl.minMin);
          const hours = mins / 60;
          const load = Math.round(hours * tpl.loadPerHr * spec.intensityBias * (0.88 + rand() * 0.24));
          const distance = Math.round(hours * tpl.kmPerHr * 1000 * (0.9 + rand() * 0.2));
          dailyLoad += load;

          // Shared team windows on Tue/Thu evening (water) and Sat morning (ride/nordic), varied otherwise
          const startMin =
            baseStartMin !== null
              ? baseStartMin + (rand() - 0.5) * 18
              : 7 * 60 + Math.floor(rand() * 13) * 55;

          const actLayer = classifySportLayer(tpl.type, tpl.name);
          const isOutdoor = tpl.type !== 'VirtualRide' && actLayer !== 'strength';
          const gps = isOutdoor ? buildDemoGpsForLayer(actLayer, rand) : null;

          activities.push({
            id: `${spec.id}-${dateStr}-${tpl.type}-${activities.length}`,
            date: dateStr,
            start_date_local: formatStartTimestamp(dateStr, startMin),
            type: tpl.type,
            name: tpl.name,
            layer: actLayer,
            moving_time: Math.round(mins * 60),
            distance,
            icu_training_load: load,
            average_heartrate: Math.round(132 + rand() * 32),
            ...(gps ? { polyline: gps.polyline, bounds: gps.bounds, gpsChecked: true, gpsSource: 'demo' } : {}),
          });
        }
      };

      maybeAdd(spec.waterRate, WATER_WORKOUTS, dow === 2 || dow === 4 ? 18 * 60 : null);
      maybeAdd(spec.cyclingRate, CYCLING_WORKOUTS, dow === 6 ? 9 * 60 + 30 : null);
      maybeAdd(spec.strengthRate, STRENGTH_WORKOUTS, dow === 1 || dow === 3 ? 17 * 60 + 30 : null);
      maybeAdd(spec.runRate, RUN_WORKOUTS, null);
      maybeAdd(0.08, NORDIC_WORKOUTS, dow === 0 ? 10 * 60 : null);

      // Exponentially weighted moving averages (standard Banister CTL=42d, ATL=7d)
      ctl = ctl + (dailyLoad - ctl) / 42;
      atl = atl + (dailyLoad - atl) / 7;
      wellness.push({
        id: dateStr,
        ctl: Math.round(ctl * 10) / 10,
        atl: Math.round(atl * 10) / 10,
      });
    }

    const events = [];

    // Create historical planned workouts (quests) from a subset of past activities + a few missed ones
    for (let i = 0; i < activities.length; i += 1) {
      const act = activities[i];
      if (rand() < 0.34) {
        events.push({
          id: `ev-${spec.id}-${act.date}-${events.length}`,
          date: act.date,
          category: 'WORKOUT',
          type: act.type,
          name: `Plán: ${act.name}`,
          layer: act.layer,
          moving_time: act.moving_time,
          icu_training_load: act.icu_training_load,
          paired_activity_id: act.id,
        });
      }
    }

    // Add 2-3 missed planned workouts in the past 30 days for realism
    for (let m = 0; m < 3; m += 1) {
      const missOffset = 2 + Math.floor(rand() * 26);
      const md = new Date(end);
      md.setDate(md.getDate() - missOffset);
      const mDate = formatIsoDate(md);
      const hasActThatDay = activities.some((a) => a.date === mDate);
      if (!hasActThatDay) {
        const tpl = WATER_WORKOUTS[Math.floor(rand() * WATER_WORKOUTS.length)];
        events.push({
          id: `ev-miss-${spec.id}-${mDate}-${m}`,
          date: mDate,
          category: 'WORKOUT',
          type: tpl.type,
          name: `Plán: ${tpl.name}`,
          layer: 'water',
          moving_time: 3600,
          icu_training_load: 62,
          paired_activity_id: null,
        });
      }
    }

    // Upcoming 10-day team schedule (today + next 9 days)
    const allPools = [
      { rate: spec.waterRate * 1.15, list: WATER_WORKOUTS },
      { rate: spec.cyclingRate * 1.05, list: CYCLING_WORKOUTS },
      { rate: spec.strengthRate * 1.05, list: STRENGTH_WORKOUTS },
    ];
    for (let fwd = 0; fwd <= 9; fwd += 1) {
      const fd = new Date(end);
      fd.setDate(fd.getDate() + fwd);
      const fDate = formatIsoDate(fd);

      if (fwd === 5) {
        events.push({
          id: `ev-race-${spec.id}-${fDate}`,
          date: fDate,
          category: 'RACE_A',
          type: 'CanoePolo',
          name: 'Týmový turnaj Kanoepolo Cup',
          layer: 'water',
          moving_time: 5400,
          icu_training_load: 110,
          paired_activity_id: null,
        });
        continue;
      }

      for (const pool of allPools) {
        if (rand() < pool.rate * 0.62) {
          const tpl = pool.list[Math.floor(rand() * pool.list.length)];
          const mins = Math.round(tpl.minMin + rand() * (tpl.maxMin - tpl.minMin));
          const load = Math.round((mins / 60) * tpl.loadPerHr * spec.intensityBias);
          events.push({
            id: `ev-up-${spec.id}-${fDate}-${events.length}`,
            date: fDate,
            category: 'WORKOUT',
            type: tpl.type,
            name: tpl.name,
            layer: classifySportLayer(tpl.type, tpl.name),
            moving_time: mins * 60,
            icu_training_load: load,
            paired_activity_id: null,
          });
          break;
        }
      }
    }

    // Add 2 canoe polo 'Rozhodování' tactical A/B scenarios
    const dToday = formatIsoDate(end);
    const dPrev = new Date(end);
    dPrev.setDate(dPrev.getDate() - 2);
    const dPrevStr = formatIsoDate(dPrev);

    events.push(
      {
        id: `ev-dec1-${spec.id}`,
        date: dToday,
        category: 'WORKOUT',
        type: 'Other',
        name: 'Rozhodování #1: Rychlý protiútok 2 na 1',
        description:
          'Získal jsi míč na půlce hřiště a jedeš s křídlem v přečíslení 2 na 1 proti jednomu obránci před bránou.\n\nA) Zrychlit středem přímo na obránce, navázat ho na sebe a v poslední chvíli nahrát volnému křídlu na zadní tyč.\nB) Okamžitě vystřelit z 6 metrů dřív, než se vrátí brankář pod bránu.',
        layer: 'other',
        moving_time: 900,
        icu_training_load: 15,
        paired_activity_id: null,
      },
      {
        id: `ev-dec2-${spec.id}`,
        date: dPrevStr,
        category: 'WORKOUT',
        type: 'Other',
        name: 'Rozhodování #2: Presink při ztrátě míče v rohu',
        description:
          'Tvůj spoluhráč ztratil míč v útočném rohu soupeře, zbývá 40 sekund do konce zápasu a vedeme o 1 gól.\n\nA) Okamžitě zatlačit soupeře v rohu ve dvou a zkusit míč vybojovat zpět.\nB) Jeden hráč zdrží rozehrávku, zbytek okamžitě couvá do kompaktní zóny před vlastní bránu.',
        layer: 'other',
        moving_time: 900,
        icu_training_load: 15,
        paired_activity_id: null,
      }
    );

    return {
      id: spec.id,
      name: spec.name,
      capNumber: spec.capNumber,
      color: spec.color,
      athleteId: null,
      encryptedApiKey: null,
      playerToken: null,
      source: 'demo',
      isDemo: true,
      joinedAt: new Date(end.getTime() - 86400000 * 30).toISOString(),
      lastSyncedAt: new Date().toISOString(),
      omittedStravaCount: 0,
      activities,
      wellness,
      events,
    };
  });

  const dToday = formatIsoDate(end);
  const dPrev = new Date(end);
  dPrev.setDate(dPrev.getDate() - 2);
  const dPrevStr = formatIsoDate(dPrev);

  const key1 = `${dToday}:rozhodovani-1-rychly-protiutok-2-na-1`;
  const key2 = `${dPrevStr}:rozhodovani-2-presink-pri-ztrate-mice-v-rohu`;

  return {
    code: 'DEMO-POLO',
    name: 'Kanoepolo Squad Praha (Demo)',
    createdAt: new Date().toISOString(),
    isDemo: true,
    players,
    decisionAnswers: {
      [key1]: {
        'demo-tereza': {
          choice: 'A',
          reason: 'Navázání obránce otevře křídlu skoro prázdnou bránu s mnohem vyšší úspěšností než střela z dálky.',
          answeredAt: new Date(end.getTime() - 3600_000 * 3).toISOString(),
          syncedToIntervals: true,
        },
        'demo-ondrej': {
          choice: 'B',
          reason: 'Pokud brankář ještě není pod bránou, rychlá střela pod břevno je jistější než riskovat pokaženou přihrávku.',
          answeredAt: new Date(end.getTime() - 3600_000 * 2).toISOString(),
          syncedToIntervals: true,
        },
      },
      [key2]: {
        'demo-jakub': {
          choice: 'B',
          reason: '40 s do konce při vedení o gól nesmíme propadnout do brejku – jeden zdrží, zbytek zpevní zónu.',
          answeredAt: new Date(end.getTime() - 86400_000).toISOString(),
          syncedToIntervals: true,
        },
        'demo-klara': {
          choice: 'B',
          reason: 'Souhlasím s B, hlavní je nedostat rychlý vyrovnávací gól z přečíslení.',
          answeredAt: new Date(end.getTime() - 80000_000).toISOString(),
          syncedToIntervals: true,
        },
      },
    },
  };
}
