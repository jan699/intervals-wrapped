/**
 * Deterministic realistic 365-day demo dataset for a Czech canoe polo player.
 * Primary sport: Kayak / Canoe Polo (water sessions, sprints, pool winter sessions, tournaments),
 * complemented by running, strength training, cycling, climbing/bouldering, and yoga/mobility.
 */

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateYmd(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

const KAYAK_OUTDOOR_NAMES = [
  'Kanoepolo trénink – hra & obrátky',
  'Kajak – sprinty 10×50 m + míč',
  'Trénink na vodě – přihrávky & střelba',
  'Kajak vytrvalost po Vltavě',
  'Kanoepolo – taktika & přesilovky',
  'Kajak – rychlé starty a eskymáky',
  'Sparingový zápas na rybníku',
  'Večerní pádlování – technika záběru',
];

const KAYAK_WINTER_NAMES = [
  'Kanoepolo bazén – sprinty a hra',
  'Zimní bazén – eskymáky & obratnost',
  'Bazén Podolí – kanoepolo zápas',
  'Kajak trenažér (ergometr) – intervaly',
];

const RUN_NAMES = [
  'Ranní klus v parku',
  'Tempový běh 8 km',
  'Fartlek – rychlost do zápasů',
  'Vyklusání po turnaji',
  'Výběh na kopec – 45 min',
];

const STRENGTH_NAMES = [
  'Síla – vršek, záda & core',
  'Posilovna – výbušnost pádla',
  'Silový základ + shyby & tlaky',
  'Kruhový trénink pro kanoepolo',
];

const RIDE_NAMES = [
  'Vytrvalostní švih na kole',
  'Odpolední kolo po práci',
  'Víkendová projížďka na gravelu',
  'Z2 regenerační jízda',
];

const CLIMB_NAMES = [
  'Bouldering – síla prstů a předloktí',
  'Lezení na stěně – vytrvalost úchopu',
  'Boulder session s týmem',
];

const YOGA_NAMES = [
  'Jóga – ramena & hrudní páteř',
  'Mobilita a protažení po vodě',
  'Večerní regenerační jóga',
];

export function generateDemoDataset(referenceDate = new Date()) {
  const rng = createRng(20261209);
  const end = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - 364);

  const activities = [];
  const wellness = [];

  let ctl = 44;
  let atl = 42;
  let actCounter = 1;

  for (let d = 0; d < 365; d++) {
    const cur = new Date(start);
    cur.setDate(start.getDate() + d);
    const ymd = formatDateYmd(cur);
    const month = cur.getMonth(); // 0-11
    const dow = cur.getDay(); // 0 Sun .. 6 Sat
    const isWeekend = dow === 0 || dow === 6;
    const isWinter = month === 0 || month === 1 || month === 10 || month === 11;

    const trainProb = isWeekend ? 0.78 : 0.64;
    let dailyLoad = 0;

    // Signature memorable days for a canoe polo player
    const isTournamentDay = d === 198;
    const isLongPaddleDay = d === 240;
    const shouldTrain = isTournamentDay || isLongPaddleDay || rng() < trainProb;

    if (shouldTrain) {
      const pick = rng();
      let type = 'Kayaking';
      let name = '';
      let movingTime = 4200;
      let distance = 6500;
      let elevation = 0;
      let load = 72;
      let avgHr = 148;
      let maxHr = 182;
      let calories = 680;
      let hour = isWeekend
        ? 9 + Math.floor(rng() * 4)
        : rng() < 0.28
          ? 7 + Math.floor(rng() * 2)
          : 17 + Math.floor(rng() * 3);

      if (isTournamentDay) {
        type = 'Kayaking';
        name = 'Turnaj Českého poháru v kanoepolu (5 zápasů)';
        movingTime = 3 * 3600 + 45 * 60;
        distance = 14800;
        elevation = 0;
        load = 218;
        avgHr = 158;
        maxHr = 191;
        calories = 2480;
        hour = 9;
      } else if (isLongPaddleDay) {
        type = 'Kayaking';
        name = 'Dlouhé pádlování – Vltava vytrvalost';
        movingTime = 2 * 3600 + 50 * 60;
        distance = 24600;
        elevation = 0;
        load = 164;
        avgHr = 144;
        maxHr = 171;
        calories = 1820;
        hour = 8;
      } else if (pick < 0.44) {
        // Kayak / Canoe Polo (44% of sessions)
        type = 'Kayaking';
        const poolSession = isWinter && rng() < 0.75;
        name = poolSession
          ? KAYAK_WINTER_NAMES[Math.floor(rng() * KAYAK_WINTER_NAMES.length)]
          : KAYAK_OUTDOOR_NAMES[Math.floor(rng() * KAYAK_OUTDOOR_NAMES.length)];
        movingTime = Math.round((poolSession ? 3300 : 4200) + rng() * 2700);
        // Pool sessions often have no GPS distance; outdoor paddle has 4–12 km
        distance = poolSession ? 0 : Math.round(4200 + rng() * 7800);
        elevation = 0;
        const isHard = rng() < 0.42;
        avgHr = Math.round((isHard ? 152 : 138) + rng() * 14);
        maxHr = Math.min(194, avgHr + Math.round(18 + rng() * 18));
        load = Math.round((movingTime / 3600) * (isHard ? 74 + rng() * 24 : 52 + rng() * 18));
        calories = Math.round((movingTime / 3600) * (isHard ? 690 : 540));
      } else if (pick < 0.62) {
        // Strength Training (18%)
        type = 'WeightTraining';
        name = STRENGTH_NAMES[Math.floor(rng() * STRENGTH_NAMES.length)];
        movingTime = Math.round(3000 + rng() * 1800);
        distance = 0;
        elevation = 0;
        avgHr = Math.round(118 + rng() * 16);
        maxHr = avgHr + Math.round(22 + rng() * 18);
        load = Math.round(34 + rng() * 28);
        calories = Math.round((movingTime / 3600) * 430);
      } else if (pick < 0.77) {
        // Running (15%)
        type = 'Run';
        name = RUN_NAMES[Math.floor(rng() * RUN_NAMES.length)];
        movingTime = Math.round(2100 + rng() * 2400);
        distance = Math.round(movingTime * (2.95 + rng() * 0.55));
        elevation = Math.round(35 + rng() * 140);
        avgHr = Math.round(146 + rng() * 18);
        maxHr = avgHr + Math.round(14 + rng() * 16);
        load = Math.round((movingTime / 3600) * (64 + rng() * 22));
        calories = Math.round((distance / 1000) * 68);
      } else if (pick < 0.87) {
        // Cycling (10%)
        type = 'Ride';
        name = RIDE_NAMES[Math.floor(rng() * RIDE_NAMES.length)];
        movingTime = Math.round((3600 + rng() * 4800) * (isWeekend ? 1.25 : 0.9));
        distance = Math.round(movingTime * (7.2 + rng() * 1.6));
        elevation = Math.round((distance / 1000) * (8 + rng() * 9));
        avgHr = Math.round(134 + rng() * 18);
        maxHr = avgHr + Math.round(18 + rng() * 16);
        load = Math.round((movingTime / 3600) * (54 + rng() * 20));
        calories = Math.round((movingTime / 3600) * 620);
      } else if (pick < 0.94) {
        // Climbing / Bouldering (7%)
        type = 'RockClimbing';
        name = CLIMB_NAMES[Math.floor(rng() * CLIMB_NAMES.length)];
        movingTime = Math.round(4200 + rng() * 2700);
        distance = 0;
        elevation = 0;
        avgHr = Math.round(116 + rng() * 16);
        maxHr = avgHr + Math.round(24 + rng() * 16);
        load = Math.round(38 + rng() * 26);
        calories = Math.round((movingTime / 3600) * 440);
      } else {
        // Yoga & Mobility (6%)
        type = 'Yoga';
        name = YOGA_NAMES[Math.floor(rng() * YOGA_NAMES.length)];
        movingTime = Math.round(1800 + rng() * 1500);
        distance = 0;
        elevation = 0;
        avgHr = Math.round(92 + rng() * 14);
        maxHr = avgHr + Math.round(12 + rng() * 10);
        load = Math.round(14 + rng() * 12);
        calories = Math.round((movingTime / 3600) * 210);
      }

      const minute = Math.floor(rng() * 60);
      const intensity = Math.round(58 + ((avgHr - 95) / 85) * 38);

      dailyLoad += load;

      activities.push({
        id: `demo-${actCounter++}`,
        start_date_local: `${ymd}T${pad2(hour)}:${pad2(minute)}:00`,
        type,
        name,
        moving_time: movingTime,
        elapsed_time: Math.round(movingTime * (1.05 + rng() * 0.1)),
        distance,
        total_elevation_gain: elevation,
        icu_training_load: load,
        icu_intensity: intensity,
        average_heartrate: avgHr,
        max_heartrate: maxHr,
        icu_average_watts: null,
        icu_weighted_avg_watts: null,
        icu_ftp: null,
        calories,
        icu_ctl: Math.round(ctl * 10) / 10,
        icu_atl: Math.round(atl * 10) / 10,
        trainer: false,
        source: 'DEMO',
      });
    }

    ctl = ctl + (dailyLoad - ctl) / 42;
    atl = atl + (dailyLoad - atl) / 7;

    wellness.push({
      id: ymd,
      ctl: Math.round(ctl * 10) / 10,
      atl: Math.round(atl * 10) / 10,
      ctlLoad: dailyLoad,
      atlLoad: dailyLoad,
    });
  }

  return {
    athleteName: 'Honza K.',
    activities,
    wellness,
    isDemo: true,
  };
}

/**
 * Deterministic 6-player canoe polo team demo dataset.
 */
export function generateTeamDemoDataset(referenceDate = new Date()) {
  const roster = [
    { id: 'team-1', name: 'Honza K.', scale: 1.05, seedShift: 0 },
    { id: 'team-2', name: 'Klára N.', scale: 0.94, seedShift: 13 },
    { id: 'team-3', name: 'Matěj S.', scale: 0.88, seedShift: 27 },
    { id: 'team-4', name: 'Tomáš D.', scale: 0.79, seedShift: 41 },
    { id: 'team-5', name: 'Bára V.', scale: 0.72, seedShift: 59 },
    { id: 'team-6', name: 'Ondra P.', scale: 0.64, seedShift: 73 },
  ];

  const base = generateDemoDataset(referenceDate);
  const members = roster.map((player, idx) => {
    const rng = createRng(20261217 + idx * 997);
    const memberActs = [];

    for (let i = 0; i < base.activities.length; i++) {
      const src = base.activities[i];
      // Vary participation rate & duration slightly per teammate
      if (rng() > player.scale * 0.92) continue;

      const timeFactor = 0.78 + rng() * 0.45 * player.scale;
      const movingTime = Math.max(900, Math.round(src.moving_time * timeFactor));
      const dist = src.distance > 0 ? Math.round(src.distance * timeFactor) : 0;
      const load = Math.max(10, Math.round(src.icu_training_load * timeFactor));

      memberActs.push({
        ...src,
        id: `${player.id}-${i}`,
        moving_time: movingTime,
        elapsed_time: Math.round(movingTime * 1.06),
        distance: dist,
        icu_training_load: load,
        calories: Math.round(src.calories * timeFactor),
        _athleteId: player.id,
        _athleteName: player.name,
      });
    }

    return {
      id: player.id,
      name: player.name,
      activities: memberActs,
    };
  });

  return {
    teamName: 'Kanoepolo Praha',
    members,
    totalRosterCount: roster.length,
    isDemo: true,
  };
}

