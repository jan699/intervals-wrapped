/**
 * Intervals Wrapped Analytics Engine — tailored for canoe polo / kayak athletes
 * and their cross-training mix (running, strength, cycling, yoga, climbing, etc.).
 */

const MONTH_NAMES_SHORT = [
  'Led', 'Úno', 'Bře', 'Dub', 'Kvě', 'Čvn',
  'Čvc', 'Srp', 'Zář', 'Říj', 'Lis', 'Pro',
];

const MONTH_NAMES_FULL = [
  'Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen',
  'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec',
];

const MONTH_NAMES_IN = [
  'v lednu', 'v únoru', 'v březnu', 'v dubnu', 'v květnu', 'v červnu',
  'v červenci', 'v srpnu', 'v září', 'v říjnu', 'v listopadu', 'v prosinci',
];

const DAY_NAMES_SHORT = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const DAY_NAMES_FULL = [
  'Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle',
];
const DAY_NAMES_IN = [
  'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu', 'v neděli',
];

const WATER_SPORT_KEYS = new Set([
  'Kayaking',
  'CanoePolo',
  'Canoeing',
  'StandUpPaddling',
  'Rowing',
]);

const SPORT_META = {
  Kayaking: { label: 'Kajak / Kanoepolo', color: '#0EA5E9' },
  CanoePolo: { label: 'Kanoepolo', color: '#0284C7' },
  Canoeing: { label: 'Kanoe / Kajak', color: '#38BDF8' },
  StandUpPaddling: { label: 'Paddleboard (SUP)', color: '#22D3EE' },
  Rowing: { label: 'Veslování / Pádlování', color: '#2DD4BF' },
  Run: { label: 'Běh', color: '#D4F542' },
  TrailRun: { label: 'Trailový běh', color: '#9ED636' },
  VirtualRun: { label: 'Běh na páse', color: '#BFE359' },
  WeightTraining: { label: 'Silový trénink', color: '#F5A623' },
  Workout: { label: 'Funkční trénink', color: '#E6C67A' },
  Crossfit: { label: 'CrossFit / HIIT', color: '#F59E0B' },
  Ride: { label: 'Cyklistika', color: '#FF4D24' },
  VirtualRide: { label: 'Trenažér / Zwift', color: '#FF7849' },
  GravelRide: { label: 'Gravel', color: '#E86A33' },
  MountainBikeRide: { label: 'MTB', color: '#D9531E' },
  EBikeRide: { label: 'E-Bike', color: '#F08C4B' },
  RockClimbing: { label: 'Lezení / Bouldering', color: '#FB7185' },
  Yoga: { label: 'Jóga & Mobilita', color: '#A3E635' },
  Swim: { label: 'Plavání', color: '#60A5FA' },
  OpenWaterSwim: { label: 'Plavání (otevřená voda)', color: '#3B82F6' },
  Walk: { label: 'Chůze', color: '#94A3B8' },
  Hike: { label: 'Turistika', color: '#34D399' },
  NordicSki: { label: 'Běžky', color: '#818CF8' },
  BackcountrySki: { label: 'Skialp', color: '#6366F1' },
  AlpineSki: { label: 'Lyžování', color: '#93C5FD' },
  InlineSkate: { label: 'Inline brusle', color: '#FB923C' },
};

export function normalizeSportMeta(rawType, rawName = '') {
  const clean = String(rawType || 'Workout').trim();
  if (SPORT_META[clean]) return { key: clean, ...SPORT_META[clean] };

  const lower = clean.toLowerCase();
  const nameLower = String(rawName || '').toLowerCase();

  if (lower.includes('kayak') || lower.includes('kajak') || lower.includes('paddle') || lower.includes('canoe') || lower.includes('kanoe')) {
    if (lower.includes('sup') || lower.includes('standup')) {
      return { key: 'StandUpPaddling', ...SPORT_META.StandUpPaddling };
    }
    if (lower.includes('canoe') && !lower.includes('polo')) {
      return { key: 'Canoeing', ...SPORT_META.Canoeing };
    }
    return { key: 'Kayaking', ...SPORT_META.Kayaking };
  }
  if (lower.includes('climb') || lower.includes('boulder') || lower.includes('lezen') || nameLower.includes('boulder') || nameLower.includes('lezení')) {
    return { key: 'RockClimbing', ...SPORT_META.RockClimbing };
  }
  if (lower.includes('yoga') || lower.includes('jóga') || lower.includes('pilates') || lower.includes('stretch') || lower.includes('mobilit')) {
    return { key: 'Yoga', ...SPORT_META.Yoga };
  }
  if (lower.includes('weight') || lower.includes('strength') || lower.includes('gym') || lower.includes('síla') || lower.includes('posilovn')) {
    return { key: 'WeightTraining', ...SPORT_META.WeightTraining };
  }
  if (lower.includes('crossfit') || lower.includes('hiit')) {
    return { key: 'Crossfit', ...SPORT_META.Crossfit };
  }
  if (lower.includes('virtual') && lower.includes('ride')) return { key: 'VirtualRide', ...SPORT_META.VirtualRide };
  if (lower.includes('gravel')) return { key: 'GravelRide', ...SPORT_META.GravelRide };
  if (lower.includes('mtb') || lower.includes('mountain')) return { key: 'MountainBikeRide', ...SPORT_META.MountainBikeRide };
  if (lower.includes('ride') || lower.includes('cycl') || lower.includes('bike') || lower.includes('kolo')) return { key: 'Ride', ...SPORT_META.Ride };
  if (lower.includes('trail')) return { key: 'TrailRun', ...SPORT_META.TrailRun };
  if (lower.includes('run') || lower.includes('běh')) return { key: 'Run', ...SPORT_META.Run };
  if (lower.includes('swim') || lower.includes('plav')) return { key: 'Swim', ...SPORT_META.Swim };
  if (lower.includes('hike') || lower.includes('turist')) return { key: 'Hike', ...SPORT_META.Hike };
  if (lower.includes('walk') || lower.includes('chůz')) return { key: 'Walk', ...SPORT_META.Walk };
  if (lower.includes('nordic') || lower.includes('ski') || lower.includes('běžk')) return { key: 'NordicSki', ...SPORT_META.NordicSki };
  if (lower.includes('row') || lower.includes('vesl')) return { key: 'Rowing', ...SPORT_META.Rowing };

  // Fallback check if generic Workout/Other has canoe polo / kayak in its name
  if (nameLower.includes('kanoepolo') || nameLower.includes('canoe polo') || nameLower.includes('kajak') || nameLower.includes('kayak') || nameLower.includes('pádlo')) {
    return { key: 'Kayaking', ...SPORT_META.Kayaking };
  }

  return { key: clean, label: clean || 'Ostatní', color: '#CBD5E1' };
}

export function getPeriodBounds(period, referenceDate = new Date()) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  if (period === 'last365') {
    const end = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    const start = new Date(end);
    start.setDate(start.getDate() - 364);
    return {
      oldest: fmt(start),
      newest: fmt(end),
      label: 'Posledních 365 dní',
      shortLabel: 'Posledních 365 dní',
    };
  }

  if (/^\d{4}$/.test(period)) {
    return {
      oldest: `${period}-01-01`,
      newest: `${period}-12-31`,
      label: `Rok ${period}`,
      shortLabel: period,
    };
  }

  return {
    oldest: '2000-01-01',
    newest: '2100-12-31',
    label: 'Všechna nahraná data',
    shortLabel: 'Celá historie',
  };
}

function getIsoWeekKey(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function computeDailyStreak(sortedDays) {
  if (sortedDays.length === 0) return { length: 0, start: null, end: null };
  let bestLen = 1;
  let bestStart = sortedDays[0];
  let bestEnd = sortedDays[0];
  let curLen = 1;
  let curStart = sortedDays[0];

  for (let i = 1; i < sortedDays.length; i++) {
    const prev = new Date(`${sortedDays[i - 1]}T00:00:00Z`);
    const cur = new Date(`${sortedDays[i]}T00:00:00Z`);
    const diffDays = Math.round((cur - prev) / 86400000);
    if (diffDays === 1) {
      curLen++;
      if (curLen > bestLen) {
        bestLen = curLen;
        bestStart = curStart;
        bestEnd = sortedDays[i];
      }
    } else if (diffDays > 1) {
      curLen = 1;
      curStart = sortedDays[i];
    }
  }
  return { length: bestLen, start: bestStart, end: bestEnd };
}

function computeWeeklyStreak(sortedWeekKeys) {
  if (sortedWeekKeys.length === 0) return 0;
  const toMonday = (key) => {
    const [yStr, wStr] = key.split('-W');
    const year = Number(yStr);
    const week = Number(wStr);
    const simple = new Date(Date.UTC(year, 0, 1 + (week - 1) * 7));
    const dow = simple.getUTCDay();
    const monday = new Date(simple);
    if (dow <= 4) monday.setUTCDate(simple.getUTCDate() - (dow === 0 ? 6 : dow - 1));
    else monday.setUTCDate(simple.getUTCDate() + (8 - dow));
    return monday.getTime();
  };

  const mondays = Array.from(new Set(sortedWeekKeys)).map(toMonday).sort((a, b) => a - b);
  let best = 1;
  let cur = 1;
  for (let i = 1; i < mondays.length; i++) {
    const diffWeeks = Math.round((mondays[i] - mondays[i - 1]) / (7 * 86400000));
    if (diffWeeks === 1) {
      cur++;
      if (cur > best) best = cur;
    } else if (diffWeeks > 1) {
      cur = 1;
    }
  }
  return best;
}

function synthesizeCtlSeries(activities, wellness) {
  const validWellness = (wellness || [])
    .filter((w) => w && w.id && Number.isFinite(Number(w.ctl)))
    .map((w) => ({
      date: String(w.id).slice(0, 10),
      ctl: Number(w.ctl),
      atl: Number.isFinite(Number(w.atl)) ? Number(w.atl) : 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (validWellness.length >= 14) {
    return validWellness;
  }

  const loadByDay = new Map();
  for (const a of activities) {
    const day = a.start_date_local.slice(0, 10);
    loadByDay.set(day, (loadByDay.get(day) || 0) + (Number(a.icu_training_load) || 0));
  }

  const days = Array.from(loadByDay.keys()).sort();
  if (days.length === 0) return [];

  const start = new Date(`${days[0]}T00:00:00Z`);
  const end = new Date(`${days[days.length - 1]}T00:00:00Z`);
  const series = [];
  let ctl = 25;
  let atl = 25;

  for (let t = start.getTime(); t <= end.getTime(); t += 86400000) {
    const d = new Date(t);
    const ymd = d.toISOString().slice(0, 10);
    const load = loadByDay.get(ymd) || 0;
    ctl = ctl + (load - ctl) / 42;
    atl = atl + (load - atl) / 7;
    series.push({
      date: ymd,
      ctl: Math.round(ctl * 10) / 10,
      atl: Math.round(atl * 10) / 10,
    });
  }
  return series;
}

function determineArchetype({
  totalElevationM,
  totalDistanceKm,
  totalHours,
  activeDays,
  dailyStreak,
  sports,
  morningRatio,
  weekendTimeRatio,
  peakCtl,
  totalActivities,
  waterSharePct,
  strengthSharePct,
  hardPct,
}) {
  const elevPerKm = totalDistanceKm > 0 ? totalElevationM / totalDistanceKm : 0;
  const significantSports = sports.filter((s) => s.sharePct >= 8).length;

  // Canoe polo / kayak-focused archetypes when water sports make up a major share
  if (waterSharePct >= 30) {
    if (hardPct >= 25 && waterSharePct >= 40) {
      return {
        title: 'Pán brankoviště',
        subtitle: 'Sprint, obrátka, střela — žádný souboj není ztracený',
        description:
          'Většinu roku jsi strávil v kajaku v ostrém zápasovém tempu. Výbušnost na krátkých úsecích a tvrdé intervaly jsou tvoje parketa.',
        traits: ['Výbušný záběr', 'Zápasové tempo', 'Živel na vodě'],
      };
    }

    if (strengthSharePct >= 14) {
      return {
        title: 'Železný pádler',
        subtitle: 'Síla z posilovny rovnou do každého záběru',
        description:
          'Kombinuješ tvrdou dřinu na vodě s poctivým silovým základem. V osobních soubojích i při dlouhých turnajích se jen tak neunavíš.',
        traits: ['Silný záběr', 'Odolný střed těla', 'Turnajová výdrž'],
      };
    }

    if (significantSports >= 4) {
      return {
        title: 'Obojživelník',
        subtitle: 'Doma v kajaku, rychlý na souši, pevný ve skále',
        description:
          'Kajak je tvoje srdcovka, ale formu stavíš chytře napříč disciplínami — běh, síla, kolo, lezení nebo jóga tě udržují v top kondici celý rok.',
        traits: ['Všestranný atlet', 'Celoroční forma', 'Pevný úchop'],
      };
    }

    if (morningRatio >= 0.4) {
      return {
        title: 'Ranní pádler',
        subtitle: 'Než se zvedne mlha nad vodou, ty už máš odtrénováno',
        description:
          'Tvoje tréninky startují brzy ráno, kdy je hladina nejklidnější. Disciplína a pravidelnost jsou tvoje největší zbraň.',
        traits: ['Ranní hladina', 'Nezlomný návyk', 'Čistá hlava'],
      };
    }

    return {
      title: 'Vodní vytrvalec',
      subtitle: 'Hladina je tvůj druhý domov od jara do zimy',
      description:
        'Kajak a pádlo tvoří páteř tvého roku. Hodiny na vodě i v bazénu ti vybudovaly motor, který nezpomalí ani v posledním zápase turnaje.',
      traits: ['Motor v kajaku', 'Vytrvalý záběr', 'Celoroční voda'],
    };
  }

  // General endurance / multisport archetypes
  if (elevPerKm >= 18 || totalElevationM >= 45000) {
    return {
      title: 'Horský kamzík',
      subtitle: 'Gravitace je pro tebe jen doporučení',
      description:
        'Každý kopec je příležitost. Tvůj poměr nastoupaných metrů k celkové vzdálenosti jasně ukazuje, že roviny tě nebaví.',
      traits: ['Milovník stoupání', 'Silná vůle v kopcích', 'Výškový sběratel'],
    };
  }

  if (morningRatio >= 0.42) {
    return {
      title: 'Ranní stroj',
      subtitle: 'Když ostatní teprve hledají budík, ty už máš odtrénováno',
      description:
        'Skoro polovina tvých tréninků startuje brzy ráno. Disciplína hned po probuzení je tvoje tajná zbraň.',
      traits: ['Ranní disciplína', 'Žádné výmluvy', 'Čistá hlava'],
    };
  }

  if (significantSports >= 3) {
    return {
      title: 'Multisportovní chameleón',
      subtitle: 'Všestrannost, která nezná sezónní pauzu',
      description:
        'Plynule střídáš různé disciplíny podle nálady i ročního období. Tělo ti děkuje za vyváženou zátěž bez stereotypu.',
      traits: ['Všestranný atlet', 'Celoroční forma', 'Odolný motor'],
    };
  }

  if (weekendTimeRatio >= 0.5) {
    return {
      title: 'Víkendový bojovník',
      subtitle: 'Sobota a neděle patří epickým výpravám',
      description:
        'V týdnu držíš rytmus a o víkendu vyrážíš na dlouhé bloky, které tvoří víc než polovinu tvého objemu.',
      traits: ['Král dlouhých bloků', 'Víkendový dobrodruh', 'Velká vytrvalost'],
    };
  }

  if (dailyStreak >= 12 || activeDays >= 230 || totalActivities >= 240) {
    return {
      title: 'Železný konzistent',
      subtitle: 'Pravidelnost poráží talent každý den v týdnu',
      description:
        'Nejde jen o jednorázové výkony, ale o neúnavný rytmus. Týden po týdnu dokazuješ, že konzistence staví největší formu.',
      traits: ['Nezlomný návyk', 'Stabilní růst', 'Nulové výmluvy'],
    };
  }

  if (peakCtl >= 80 || totalHours >= 420) {
    return {
      title: 'Vytrvalostní lokomotiva',
      subtitle: 'Motor naladěný na dlouhé tratě',
      description:
        'Tvůj tréninkový objem i vrcholová kondice (CTL) patří mezi špičku hobíků. Jedeš jako dobře promazaný stroj.',
      traits: ['Vysoký objem', 'Silný aerobní základ', 'Tah na branku'],
    };
  }

  return {
    title: 'Konzistentní motor',
    subtitle: 'Vyvážený trénink s chutí do další sezóny',
    description:
      'Držíš si zdravé, udržitelné tempo napříč celým rokem. Každý kilometr a každá hodina tě posouvají dál.',
    traits: ['Zdravý balanc', 'Chytrý trénink', 'Radost z pohybu'],
  };
}

export function computeWrapped(rawActivities, rawWellness = [], options = {}) {
  const { period = 'last365', athleteName = 'Sportovec', referenceDate = new Date() } = options;
  const bounds = getPeriodBounds(period, referenceDate);

  const filtered = (rawActivities || [])
    .filter((a) => {
      if (!a || !a.start_date_local) return false;
      const ymd = String(a.start_date_local).slice(0, 10);
      return ymd >= bounds.oldest && ymd <= bounds.newest;
    })
    .sort((a, b) => String(a.start_date_local).localeCompare(String(b.start_date_local)));

  if (filtered.length === 0) {
    throw new Error(
      `V období „${bounds.label}“ nebyly nalezeny žádné aktivity. Zkus vybrat jiné období (např. jiný rok nebo Všechna data).`
    );
  }

  const filteredWellness = (rawWellness || []).filter((w) => {
    if (!w || !w.id) return false;
    const ymd = String(w.id).slice(0, 10);
    return ymd >= bounds.oldest && ymd <= bounds.newest;
  });

  let totalMovingSec = 0;
  let totalDistanceM = 0;
  let totalElevationM = 0;
  let totalLoad = 0;
  let totalCalories = 0;

  // Water / Kayak specific accumulators
  let waterMovingSec = 0;
  let waterDistanceM = 0;
  let waterSessions = 0;
  let longestWater = null;

  const activeDaySet = new Set();
  const weekTotals = new Map();
  const sportMap = new Map();
  const monthMap = new Map();

  const dowStats = Array.from({ length: 7 }, (_, i) => ({
    index: i,
    short: DAY_NAMES_SHORT[i],
    full: DAY_NAMES_FULL[i],
    inPhrase: DAY_NAMES_IN[i],
    count: 0,
    hours: 0,
  }));

  const todBuckets = {
    morning: { label: 'Ráno (5–9 h)', count: 0 },
    midday: { label: 'Dopoledne (9–14 h)', count: 0 },
    afternoon: { label: 'Odpoledne (14–18 h)', count: 0 },
    evening: { label: 'Večer (18–5 h)', count: 0 },
  };

  const intensityBuckets = { easy: 0, moderate: 0, hard: 0 };

  let maxFtp = 0;
  let maxNp = 0;
  let maxHr = 0;
  let hrSum = 0;
  let hrCount = 0;

  let longestByTime = null;
  let longestByDistance = null;
  let highestElevation = null;
  let hardestByLoad = null;

  for (const act of filtered) {
    const movingSec = Number(act.moving_time) || Number(act.elapsed_time) || 0;
    const distM = Number(act.distance) || 0;
    const elevM = Number(act.total_elevation_gain) || 0;
    const load = Number(act.icu_training_load) || 0;
    const cal = Number(act.calories) || 0;

    totalMovingSec += movingSec;
    totalDistanceM += distM;
    totalElevationM += elevM;
    totalLoad += load;
    totalCalories += cal;

    const ymd = String(act.start_date_local).slice(0, 10);
    activeDaySet.add(ymd);

    const dt = new Date(act.start_date_local);
    const jsDow = Number.isNaN(dt.getTime()) ? 1 : dt.getDay();
    const monDow = jsDow === 0 ? 6 : jsDow - 1;
    dowStats[monDow].count += 1;
    dowStats[monDow].hours += movingSec / 3600;

    const hour = Number.isNaN(dt.getTime()) ? 12 : dt.getHours();
    if (hour >= 5 && hour < 9) todBuckets.morning.count++;
    else if (hour >= 9 && hour < 14) todBuckets.midday.count++;
    else if (hour >= 14 && hour < 18) todBuckets.afternoon.count++;
    else todBuckets.evening.count++;

    if (!Number.isNaN(dt.getTime())) {
      const wk = getIsoWeekKey(dt);
      const prevWk = weekTotals.get(wk) || { key: wk, hours: 0, load: 0, count: 0 };
      prevWk.hours += movingSec / 3600;
      prevWk.load += load;
      prevWk.count += 1;
      weekTotals.set(wk, prevWk);
    }

    const ym = ymd.slice(0, 7);
    const mIdx = Number(ym.slice(5, 7)) - 1;
    const prevM = monthMap.get(ym) || {
      ym,
      year: Number(ym.slice(0, 4)),
      monthIndex: mIdx,
      short: MONTH_NAMES_SHORT[mIdx] || ym,
      full: MONTH_NAMES_FULL[mIdx] || ym,
      inPhrase: MONTH_NAMES_IN[mIdx] || ym,
      hours: 0,
      distanceKm: 0,
      elevationM: 0,
      load: 0,
      count: 0,
    };
    prevM.hours += movingSec / 3600;
    prevM.distanceKm += distM / 1000;
    prevM.elevationM += elevM;
    prevM.load += load;
    prevM.count += 1;
    monthMap.set(ym, prevM);

    const meta = normalizeSportMeta(act.type, act.name);
    const prevS = sportMap.get(meta.key) || {
      key: meta.key,
      label: meta.label,
      color: meta.color,
      count: 0,
      hours: 0,
      distanceKm: 0,
      elevationM: 0,
      load: 0,
    };
    prevS.count += 1;
    prevS.hours += movingSec / 3600;
    prevS.distanceKm += distM / 1000;
    prevS.elevationM += elevM;
    prevS.load += load;
    sportMap.set(meta.key, prevS);

    if (WATER_SPORT_KEYS.has(meta.key)) {
      waterMovingSec += movingSec;
      waterDistanceM += distM;
      waterSessions += 1;
      if (!longestWater || movingSec > (Number(longestWater.moving_time) || 0)) {
        longestWater = act;
      }
    }

    const ftp = Number(act.icu_ftp) || 0;
    const np = Number(act.icu_weighted_avg_watts) || Number(act.icu_average_watts) || 0;
    const avgHr = Number(act.average_heartrate) || 0;
    const actMaxHr = Number(act.max_heartrate) || 0;
    const intensity = Number(act.icu_intensity);

    if (ftp > maxFtp) maxFtp = ftp;
    if (np > maxNp) maxNp = np;
    if (actMaxHr > maxHr) maxHr = actMaxHr;
    if (avgHr > 0) {
      hrSum += avgHr;
      hrCount += 1;
    }

    if (Number.isFinite(intensity) && intensity > 0) {
      if (intensity < 75) intensityBuckets.easy++;
      else if (intensity < 88) intensityBuckets.moderate++;
      else intensityBuckets.hard++;
    } else if (load > 0) {
      const loadPerHour = movingSec > 0 ? load / (movingSec / 3600) : load;
      if (loadPerHour < 55) intensityBuckets.easy++;
      else if (loadPerHour < 75) intensityBuckets.moderate++;
      else intensityBuckets.hard++;
    }

    if (!longestByTime || movingSec > (Number(longestByTime.moving_time) || 0)) {
      longestByTime = act;
    }
    if (distM > 0 && (!longestByDistance || distM > (Number(longestByDistance.distance) || 0))) {
      longestByDistance = act;
    }
    if (elevM > 0 && (!highestElevation || elevM > (Number(highestElevation.total_elevation_gain) || 0))) {
      highestElevation = act;
    }
    if (load > 0 && (!hardestByLoad || load > (Number(hardestByLoad.icu_training_load) || 0))) {
      hardestByLoad = act;
    }
  }

  const totalHours = totalMovingSec / 3600;
  const totalDistanceKm = totalDistanceM / 1000;
  const activeDays = activeDaySet.size;

  const sports = Array.from(sportMap.values())
    .sort((a, b) => b.hours - a.hours)
    .map((s) => ({
      ...s,
      sharePct: totalHours > 0 ? Math.round((s.hours / totalHours) * 100) : 0,
    }));

  const waterHours = waterMovingSec / 3600;
  const waterDistanceKm = waterDistanceM / 1000;
  const waterSharePct = totalHours > 0 ? Math.round((waterHours / totalHours) * 100) : 0;
  const strengthSport = sports.find((s) => s.key === 'WeightTraining' || s.key === 'Crossfit');
  const strengthSharePct = strengthSport ? strengthSport.sharePct : 0;

  let months = Array.from(monthMap.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  if (months.length > 12) {
    months = months.slice(-12);
  }
  const peakMonth = months.reduce((best, m) => (!best || m.hours > best.hours ? m : best), null);

  const sortedDays = Array.from(activeDaySet).sort();
  const dailyStreak = computeDailyStreak(sortedDays);
  const weeklyStreak = computeWeeklyStreak(Array.from(weekTotals.keys()));
  const biggestWeek = Array.from(weekTotals.values()).reduce(
    (best, w) => (!best || w.hours > best.hours ? w : best),
    null
  );

  const firstDay = new Date(`${sortedDays[0]}T00:00:00Z`);
  const lastDay = new Date(`${sortedDays[sortedDays.length - 1]}T00:00:00Z`);
  const spanDays = Math.max(7, Math.round((lastDay - firstDay) / 86400000) + 1);
  const spanWeeks = Math.max(1, spanDays / 7);
  const avgWeeklyHours = totalHours / spanWeeks;

  const favoriteDay = dowStats.reduce((best, d) => (!best || d.hours > best.hours ? d : best), dowStats[0]);
  const weekendHours = dowStats[5].hours + dowStats[6].hours;
  const weekendTimeRatio = totalHours > 0 ? weekendHours / totalHours : 0;

  const todList = Object.values(todBuckets);
  const favoriteTimeOfDay = todList.reduce((best, b) => (!best || b.count > best.count ? b : best), todList[0]);
  const morningRatio = filtered.length > 0 ? todBuckets.morning.count / filtered.length : 0;

  const ctlSeries = synthesizeCtlSeries(filtered, filteredWellness);
  let peakCtl = 0;
  let peakCtlDate = null;
  let startCtl = 0;
  let endCtl = 0;
  if (ctlSeries.length > 0) {
    startCtl = ctlSeries[0].ctl;
    endCtl = ctlSeries[ctlSeries.length - 1].ctl;
    for (const pt of ctlSeries) {
      if (pt.ctl > peakCtl) {
        peakCtl = pt.ctl;
        peakCtlDate = pt.date;
      }
    }
  }

  const intensityTotal = intensityBuckets.easy + intensityBuckets.moderate + intensityBuckets.hard;
  const intensityPct = intensityTotal > 0
    ? {
        easy: Math.round((intensityBuckets.easy / intensityTotal) * 100),
        moderate: Math.round((intensityBuckets.moderate / intensityTotal) * 100),
        hard: Math.round((intensityBuckets.hard / intensityTotal) * 100),
      }
    : { easy: 60, moderate: 25, hard: 15 };

  // Fun Czech + Canoe Polo equivalents
  // 1 canoe polo match = 2 × 10 min = 20 min net playing time
  const equivalents = {
    snezkaCount: Math.round((totalElevationM / 1603) * 10) / 10,
    everestCount: Math.round((totalElevationM / 8848) * 10) / 10,
    marathons: Math.round((totalDistanceKm / 42.195) * 10) / 10,
    pragueToBrno: Math.round((totalDistanceKm / 205) * 10) / 10,
    fullDaysMoving: Math.round((totalHours / 24) * 10) / 10,
    poloMatches: Math.round((waterHours > 0 ? waterHours : totalHours) * 3), // 20 min each
    vltavaTrips: Math.round(((waterDistanceKm > 0 ? waterDistanceKm : totalDistanceKm) / 430) * 10) / 10,
  };

  const archetype = determineArchetype({
    totalElevationM,
    totalDistanceKm,
    totalHours,
    activeDays,
    dailyStreak: dailyStreak.length,
    sports,
    morningRatio,
    weekendTimeRatio,
    peakCtl,
    totalActivities: filtered.length,
    waterSharePct,
    strengthSharePct,
    hardPct: intensityPct.hard,
  });

  const formatRecord = (act) =>
    act
      ? {
          name: act.name || normalizeSportMeta(act.type, act.name).label,
          sport: normalizeSportMeta(act.type, act.name).label,
          date: String(act.start_date_local).slice(0, 10),
          movingSec: Number(act.moving_time) || 0,
          distanceKm: (Number(act.distance) || 0) / 1000,
          elevationM: Number(act.total_elevation_gain) || 0,
          load: Number(act.icu_training_load) || 0,
          athleteName: act._athleteName || '',
        }
      : null;

  return {
    athleteName,
    periodLabel: bounds.label,
    periodShort: bounds.shortLabel,
    dateRange: {
      first: sortedDays[0],
      last: sortedDays[sortedDays.length - 1],
    },
    isWaterFocused: waterSharePct >= 25,
    water: {
      hours: waterHours,
      distanceKm: waterDistanceKm,
      sessions: waterSessions,
      sharePct: waterSharePct,
    },
    totals: {
      activities: filtered.length,
      activeDays,
      activeDayPct: Math.min(100, Math.round((activeDays / Math.min(365, spanDays)) * 100)),
      hours: totalHours,
      distanceKm: totalDistanceKm,
      elevationM: totalElevationM,
      load: Math.round(totalLoad),
      calories: Math.round(totalCalories),
      avgWeeklyHours,
    },
    sports,
    months,
    peakMonth,
    dowStats,
    favoriteDay,
    favoriteTimeOfDay,
    streaks: {
      daily: dailyStreak,
      weekly: weeklyStreak,
      biggestWeek,
    },
    fitness: {
      ctlSeries,
      peakCtl: Math.round(peakCtl),
      peakCtlDate,
      startCtl: Math.round(startCtl),
      endCtl: Math.round(endCtl),
      ctlDelta: Math.round(endCtl - startCtl),
      maxFtp: Math.round(maxFtp),
      maxNp: Math.round(maxNp),
      avgHr: hrCount > 0 ? Math.round(hrSum / hrCount) : 0,
      maxHr: Math.round(maxHr),
      intensityPct,
    },
    records: {
      longestTime: formatRecord(longestByTime),
      longestDistance: formatRecord(longestByDistance),
      longestWater: formatRecord(longestWater),
      highestElevation: formatRecord(highestElevation),
      hardestLoad: formatRecord(hardestByLoad),
    },
    equivalents,
    archetype,
  };
}

function determineTeamArchetype({ waterSharePct, avgHoursPerMember, memberCount, sports }) {
  const significantSports = sports.filter((s) => s.sharePct >= 8).length;

  if (waterSharePct >= 30) {
    if (avgHoursPerMember >= 220) {
      return {
        title: 'Kanoepolová flotila',
        subtitle: `${memberCount} pádlerů, jeden neúnavný týmový motor`,
        description:
          'Společně jste na vodě i v posilovně odmakali stovky hodin. Taková týmová báze se v zápasech nezapře.',
        traits: ['Silná flotila', 'Zápasová výdrž', 'Týmový tah'],
      };
    }
    return {
      title: 'Vodní smečka',
      subtitle: 'Spolu na vodě, spolu na břehu',
      description:
        'Kajak a kanoepolo drží vaši partu pohromadě po celý rok — od zimního bazénu až po letní turnaje.',
      traits: ['Srdcem na vodě', 'Týmový duch', 'Celoroční voda'],
    };
  }

  if (significantSports >= 4) {
    return {
      title: 'Multisportovní oddíl',
      subtitle: 'Tým, který se nezalekne žádné disciplíny',
      description:
        'Od vody přes běh a kolo až po sílu a lezení — všestrannost dělá z vašeho týmu partu do každého počasí.',
      traits: ['Všestranný tým', 'Celoroční forma', 'Odolná parta'],
    };
  }

  return {
    title: 'Železná parta',
    subtitle: 'Společná dřina, která táhne celý tým nahoru',
    description:
      'Když maká celý tým, jde všechno líp. Pravidelnost a týmová motivace vás posouvají každou sezónu dál.',
    traits: ['Týmová konzistence', 'Vzájemná motivace', 'Silná sezóna'],
  };
}

/**
 * Compute aggregated Team Wrapped from an array of `{ id, name, activities }` members.
 */
export function computeTeamWrapped(members, options = {}) {
  const {
    period = 'last365',
    teamName = 'Náš tým',
    referenceDate = new Date(),
    totalRosterCount = null,
  } = options;

  const bounds = getPeriodBounds(period, referenceDate);
  const allActivities = [];
  const memberSummaries = [];

  for (const member of members || []) {
    const valid = (member.activities || [])
      .filter((a) => {
        if (!a || !a.start_date_local) return false;
        const ymd = String(a.start_date_local).slice(0, 10);
        return ymd >= bounds.oldest && ymd <= bounds.newest;
      })
      .map((a) => ({
        ...a,
        _athleteId: a._athleteId || member.id,
        _athleteName: a._athleteName || member.name,
      }));

    if (valid.length === 0) continue;

    let hours = 0;
    let waterHours = 0;
    let distanceKm = 0;
    let load = 0;
    const days = new Set();

    for (const act of valid) {
      const sec = Number(act.moving_time) || Number(act.elapsed_time) || 0;
      hours += sec / 3600;
      distanceKm += (Number(act.distance) || 0) / 1000;
      load += Number(act.icu_training_load) || 0;
      days.add(String(act.start_date_local).slice(0, 10));

      const meta = normalizeSportMeta(act.type, act.name);
      if (WATER_SPORT_KEYS.has(meta.key)) {
        waterHours += sec / 3600;
      }
      allActivities.push(act);
    }

    memberSummaries.push({
      id: member.id,
      name: member.name,
      hours,
      waterHours,
      distanceKm,
      load: Math.round(load),
      activities: valid.length,
      activeDays: days.size,
    });
  }

  if (allActivities.length === 0 || memberSummaries.length === 0) {
    throw new Error(
      `V období „${bounds.label}“ nebyly u členů týmu nalezeny žádné aktivity.`
    );
  }

  const base = computeWrapped(allActivities, [], {
    period,
    athleteName: teamName,
    referenceDate,
  });

  const totalHours = base.totals.hours || 1;
  const leaderboard = memberSummaries
    .sort((a, b) => b.hours - a.hours)
    .map((m) => ({
      ...m,
      sharePct: Math.round((m.hours / totalHours) * 100),
    }));

  const topHours = leaderboard[0] || null;
  const topWater = [...leaderboard].filter((m) => m.waterHours > 0).sort((a, b) => b.waterHours - a.waterHours)[0] || null;
  const topDays = [...leaderboard].sort((a, b) => b.activeDays - a.activeDays)[0] || null;
  const topLoad = [...leaderboard].filter((m) => m.load > 0).sort((a, b) => b.load - a.load)[0] || null;

  const avgHoursPerMember = base.totals.hours / leaderboard.length;
  const teamArchetype = determineTeamArchetype({
    waterSharePct: base.water.sharePct,
    avgHoursPerMember,
    memberCount: leaderboard.length,
    sports: base.sports,
  });

  return {
    ...base,
    isTeam: true,
    archetype: teamArchetype,
    team: {
      memberCount: leaderboard.length,
      totalRosterCount: totalRosterCount || leaderboard.length,
      avgHoursPerMember,
      leaderboard,
      awards: {
        topHours,
        topWater,
        topDays,
        topLoad,
      },
    },
  };
}

