/**
 * Deterministic realistic 365-day demo dataset for a Czech multisport endurance athlete.
 * Includes cycling, gravel, trail/road running, swimming, strength training, and cross-country skiing,
 * with realistic seasonal progression, CTL/ATL fitness curve, power/HR, and memorable Czech routes.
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

const RIDE_NAMES = [
  'Ranní švih přes Křivoklátsko',
  'Brdské hřebeny – vytrvalost',
  'Tempo intervaly 3×15 min',
  'Krkonošská klasika přes Špindl',
  'Jizerské stoupání & káva',
  'VO2max kopce u Berounky',
  'Víkendová stovka na Karlštejn',
  'Gravel podél Sázavy',
  'Z2 základ po práci',
  'Beskydský okruh – Pustevny',
];

const VIRTUAL_RIDE_NAMES = [
  'Zwift – Sweet Spot 2×20',
  'Trenažér – zimní Z2 základ',
  'Zwift Race – Watopia Flat',
  'Trenažér – kadence & práh',
];

const RUN_NAMES = [
  'Ranní klus v Prokopském údolí',
  'Fartlek podél Vltavy',
  'Tempový běh 10 km',
  'Regenerační výklus po kole',
  'Dráha – 6×1000 m',
];

const TRAIL_NAMES = [
  'Trail přes Ještědský hřeben',
  'Šumavský výběh na Boubín',
  'Krkonošský trail – Sněžka',
  'Horský běh Brdy',
];

const SWIM_NAMES = [
  'Bazén Podolí – technika + 400ky',
  'Ranní plavání 2500 m',
  'Otevřená voda – Slapy',
];

const STRENGTH_NAMES = [
  'Core & silový základ',
  'Nohy + mobilita (posilovna)',
  'Kruhový trénink pro vytrvalce',
];

const SKI_NAMES = [
  'Jizerská magistrála – skate',
  'Bedřichov – 30 km klasika',
];

export function generateDemoDataset(referenceDate = new Date()) {
  const rng = createRng(20261208);
  const end = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - 364);

  const activities = [];
  const wellness = [];

  let ctl = 48;
  let atl = 44;
  let ftp = 268;
  let actCounter = 1;

  for (let d = 0; d < 365; d++) {
    const cur = new Date(start);
    cur.setDate(start.getDate() + d);
    const ymd = formatDateYmd(cur);
    const month = cur.getMonth(); // 0-11
    const dow = cur.getDay(); // 0 Sun .. 6 Sat
    const isWeekend = dow === 0 || dow === 6;

    // Seasonal training volume factor (peaks in May-August)
    const seasonFactor = 0.72 + 0.45 * Math.sin(((month - 1.5) / 12) * Math.PI * 2);
    const trainProb = isWeekend ? 0.84 : 0.62;

    // Slowly build FTP through spring/summer
    if (month >= 3 && month <= 7 && d % 28 === 0) {
      ftp = Math.min(298, ftp + 4);
    }

    let dailyLoad = 0;

    // Inject signature memorable epic days
    const isEpicRide = d === 212;
    const isEpicTrail = d === 258;
    const shouldTrain = isEpicRide || isEpicTrail || rng() < trainProb;

    if (shouldTrain) {
      const pick = rng();
      let type = 'Ride';
      let name = '';
      let movingTime = 3600;
      let distance = 30000;
      let elevation = 300;
      let load = 60;
      let avgHr = 142;
      let maxHr = 168;
      let avgWatts = null;
      let npWatts = null;
      let calories = 700;
      let hour = isWeekend ? 8 + Math.floor(rng() * 3) : rng() < 0.46 ? 6 + Math.floor(rng() * 2) : 17 + Math.floor(rng() * 2);

      if (isEpicRide) {
        type = 'Ride';
        name = 'Královská etapa – Krušné hory & Klínovec';
        movingTime = 6 * 3600 + 18 * 60;
        distance = 178400;
        elevation = 3140;
        load = 294;
        avgHr = 149;
        maxHr = 183;
        avgWatts = 216;
        npWatts = 244;
        calories = 4680;
        hour = 7;
      } else if (isEpicTrail) {
        type = 'TrailRun';
        name = 'Krkonošský horský maraton (trénink)';
        movingTime = 4 * 3600 + 12 * 60;
        distance = 38200;
        elevation = 1680;
        load = 238;
        avgHr = 156;
        maxHr = 186;
        calories = 2950;
        hour = 7;
      } else if ((month === 0 || month === 1 || month === 11) && pick < 0.22) {
        // Winter: cross-country ski or indoor trainer
        if (isWeekend && rng() < 0.55) {
          type = 'NordicSki';
          name = SKI_NAMES[Math.floor(rng() * SKI_NAMES.length)];
          movingTime = Math.round((5400 + rng() * 4800));
          distance = Math.round(movingTime * (3.6 + rng() * 0.9));
          elevation = Math.round(320 + rng() * 480);
          load = Math.round((movingTime / 3600) * (58 + rng() * 20));
          avgHr = Math.round(145 + rng() * 14);
          maxHr = avgHr + Math.round(16 + rng() * 14);
          calories = Math.round((movingTime / 3600) * 760);
        } else {
          type = 'VirtualRide';
          name = VIRTUAL_RIDE_NAMES[Math.floor(rng() * VIRTUAL_RIDE_NAMES.length)];
          movingTime = Math.round(3000 + rng() * 3000);
          distance = Math.round(movingTime * (8.5 + rng() * 1.5));
          elevation = Math.round(250 + rng() * 450);
          avgWatts = Math.round(ftp * (0.72 + rng() * 0.16));
          npWatts = Math.round(avgWatts * (1.03 + rng() * 0.06));
          load = Math.round((movingTime / 3600) * Math.pow(npWatts / ftp, 2) * 100);
          avgHr = Math.round(140 + rng() * 18);
          maxHr = avgHr + Math.round(14 + rng() * 16);
          calories = Math.round(avgWatts * (movingTime / 1000) * 3.6);
        }
      } else if (pick < 0.44) {
        // Outdoor Ride
        type = 'Ride';
        name = RIDE_NAMES[Math.floor(rng() * RIDE_NAMES.length)];
        const baseHours = isWeekend ? 2.4 + rng() * 2.5 : 1.1 + rng() * 1.1;
        movingTime = Math.round(baseHours * 3600 * Math.max(0.75, seasonFactor));
        const speedMs = 7.4 + rng() * 2.0; // 26.6 - 33.8 km/h
        distance = Math.round(movingTime * speedMs);
        elevation = Math.round((distance / 1000) * (10 + rng() * 11));
        avgWatts = Math.round(ftp * (0.66 + rng() * 0.17));
        npWatts = Math.round(avgWatts * (1.06 + rng() * 0.07));
        load = Math.round((movingTime / 3600) * Math.pow(npWatts / ftp, 2) * 100);
        avgHr = Math.round(136 + rng() * 19);
        maxHr = avgHr + Math.round(18 + rng() * 18);
        calories = Math.round(avgWatts * (movingTime / 1000) * 3.6);
      } else if (pick < 0.68) {
        // Road Run
        type = 'Run';
        name = RUN_NAMES[Math.floor(rng() * RUN_NAMES.length)];
        movingTime = Math.round((2100 + rng() * 2700) * (isWeekend ? 1.2 : 1));
        const paceMs = 3.1 + rng() * 0.55; // ~4:35 - 5:22 /km
        distance = Math.round(movingTime * paceMs);
        elevation = Math.round(50 + rng() * 180);
        load = Math.round((movingTime / 3600) * (64 + rng() * 24));
        avgHr = Math.round(146 + rng() * 18);
        maxHr = avgHr + Math.round(14 + rng() * 16);
        calories = Math.round((distance / 1000) * 69);
      } else if (pick < 0.79) {
        // Trail Run
        type = 'TrailRun';
        name = TRAIL_NAMES[Math.floor(rng() * TRAIL_NAMES.length)];
        movingTime = Math.round((3400 + rng() * 4400) * (isWeekend ? 1.15 : 0.9));
        const paceMs = 2.45 + rng() * 0.45;
        distance = Math.round(movingTime * paceMs);
        elevation = Math.round((distance / 1000) * (28 + rng() * 22));
        load = Math.round((movingTime / 3600) * (72 + rng() * 22));
        avgHr = Math.round(150 + rng() * 14);
        maxHr = avgHr + Math.round(15 + rng() * 16);
        calories = Math.round((distance / 1000) * 78);
      } else if (pick < 0.9) {
        // Swimming
        type = 'Swim';
        name = SWIM_NAMES[Math.floor(rng() * SWIM_NAMES.length)];
        movingTime = Math.round(2200 + rng() * 1400);
        distance = Math.round(1800 + rng() * 1400);
        elevation = 0;
        load = Math.round((movingTime / 3600) * (52 + rng() * 18));
        avgHr = Math.round(132 + rng() * 14);
        maxHr = avgHr + Math.round(14 + rng() * 12);
        calories = Math.round((movingTime / 3600) * 580);
      } else {
        // Strength
        type = 'WeightTraining';
        name = STRENGTH_NAMES[Math.floor(rng() * STRENGTH_NAMES.length)];
        movingTime = Math.round(2400 + rng() * 1500);
        distance = 0;
        elevation = 0;
        load = Math.round(26 + rng() * 22);
        avgHr = Math.round(112 + rng() * 16);
        maxHr = avgHr + Math.round(20 + rng() * 15);
        calories = Math.round((movingTime / 3600) * 390);
      }

      const minute = Math.floor(rng() * 60);
      const intensity = Math.round(
        npWatts ? (npWatts / ftp) * 100 : 62 + ((avgHr - 110) / 70) * 32
      );

      dailyLoad += load;

      activities.push({
        id: `demo-${actCounter++}`,
        start_date_local: `${ymd}T${pad2(hour)}:${pad2(minute)}:00`,
        type,
        name,
        moving_time: movingTime,
        elapsed_time: Math.round(movingTime * (1.03 + rng() * 0.08)),
        distance,
        total_elevation_gain: elevation,
        icu_training_load: load,
        icu_intensity: intensity,
        average_heartrate: avgHr,
        max_heartrate: maxHr,
        icu_average_watts: avgWatts,
        icu_weighted_avg_watts: npWatts,
        icu_ftp: avgWatts ? ftp : null,
        calories,
        icu_ctl: Math.round(ctl * 10) / 10,
        icu_atl: Math.round(atl * 10) / 10,
        trainer: type === 'VirtualRide',
        source: 'DEMO',
      });
    }

    // Exponentially weighted moving averages (standard 42d CTL / 7d ATL)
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
    athleteName: 'Jan Novák',
    activities,
    wellness,
    isDemo: true,
  };
}
