/**
 * Sport layer classification & race timeline analytics engine for Intervals Arena.
 */

export const SPORT_LAYERS = {
  water: {
    id: 'water',
    label: 'Kanoepolo & Kajak',
    shortLabel: 'Voda',
    accent: '#0284C7',
    description: 'Kanoepolo, kajak, pádlování, veslování a vodní trenažér',
  },
  cycling: {
    id: 'cycling',
    label: 'Cyklistika',
    shortLabel: 'Kolo',
    accent: '#EA580C',
    description: 'Silnice, gravel, MTB i trenažér / Zwift',
  },
  strength: {
    id: 'strength',
    label: 'Síla & Posilovna',
    shortLabel: 'Síla',
    accent: '#B45309',
    description: 'Posilovna, CrossFit, funkční trénink, lezení a mobilita',
  },
  running: {
    id: 'running',
    label: 'Běh',
    shortLabel: 'Běh',
    accent: '#C83E2B',
    description: 'Silniční běh, trail, dráha, běžecký pás i výběhy',
  },
  nordic: {
    id: 'nordic',
    label: 'Běžkování',
    shortLabel: 'Běžky',
    accent: '#0891B2',
    description: 'Běžky (klasika i skate), kolečkové lyže a skialp',
  },
  all: {
    id: 'all',
    label: 'Celkový závod',
    shortLabel: 'Vše',
    accent: '#15803D',
    description: 'Kombinace všech sportů (voda, kolo, síla, běh, běžky a ostatní)',
  },
};

export const METRICS = {
  load: { id: 'load', label: 'Tréninková zátěž (Load)', shortLabel: 'Load', unit: 'TSS' },
  time: { id: 'time', label: 'Čas tréninku', shortLabel: 'Čas', unit: 'h' },
  distance: { id: 'distance', label: 'Vzdálenost', shortLabel: 'Vzdálenost', unit: 'km' },
  ctl: { id: 'ctl', label: 'Kondice (CTL)', shortLabel: 'CTL', unit: 'CTL' },
  sessions: { id: 'sessions', label: 'Počet tréninků', shortLabel: 'Tréninky', unit: '×' },
};

const WATER_TYPES = new Set([
  'Kayaking',
  'CanoePolo',
  'Canoeing',
  'StandUpPaddling',
  'Rowing',
  'VirtualRow',
]);

const CYCLING_TYPES = new Set([
  'Ride',
  'VirtualRide',
  'GravelRide',
  'MountainBikeRide',
  'EBikeRide',
  'EMountainBikeRide',
  'Velomobile',
  'Handcycle',
]);

const RUNNING_TYPES = new Set([
  'Run',
  'TrailRun',
  'VirtualRun',
  'TrackRun',
  'Treadmill',
]);

const NORDIC_TYPES = new Set([
  'NordicSki',
  'CrossCountrySki',
  'RollerSki',
  'BackcountrySki',
  'Snowshoe',
]);

const STRENGTH_TYPES = new Set([
  'WeightTraining',
  'Crossfit',
  'Workout',
  'Yoga',
  'Pilates',
  'RockClimbing',
  'HighIntensityIntervalTraining',
  'Elliptical',
  'StairStepper',
]);

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Classifies an Intervals.icu activity or planned event into one of the primary race layers:
 * 'water' | 'cycling' | 'strength' | 'running' | 'nordic' | 'other'
 */
export function classifySportLayer(rawType, rawName = '', rawDescription = '') {
  const type = String(rawType || '').trim();
  const typeNorm = normalizeText(type);
  const textNorm = normalizeText(`${rawName || ''} ${rawDescription || ''}`);

  if (
    WATER_TYPES.has(type) ||
    /kayak|kajak|canoe|kanoe|paddle|padlo|polo|row|vesl|sup|vodn/.test(typeNorm) ||
    /kanoepolo|canoe\s*polo|kajak|kayak|padl|ergometr|na\s*vode/.test(textNorm)
  ) {
    return 'water';
  }

  if (
    CYCLING_TYPES.has(type) ||
    /ride|cycl|bike|gravel|mtb|kolo|zwift/.test(typeNorm) ||
    /zwift|cyklo|silnicka|trenazer|na\s*kole/.test(textNorm)
  ) {
    return 'cycling';
  }

  if (
    NORDIC_TYPES.has(type) ||
    /nordic|crosscountry|rollerski|backcountryski|xcski/.test(typeNorm) ||
    /\bbezk|bezkov|\bskialp\b|koleckove\s*lyze|nordic\s*ski|cross\s*country\s*ski|xc\s*ski/.test(
      textNorm
    )
  ) {
    return 'nordic';
  }

  if (
    RUNNING_TYPES.has(type) ||
    /\brun\b|trailrun|virtualrun|treadmill|jog|beh/.test(typeNorm) ||
    /\bbeh\b|\bbehani\b|\bbezeck|\bvyklus\b|\bklus\b|\bvybeh\b|maraton|fartlek|trail\s*run|bezecky\s*pas/.test(
      textNorm
    )
  ) {
    return 'running';
  }

  if (
    STRENGTH_TYPES.has(type) ||
    /weight|strength|gym|crossfit|hiit|climb|boulder|yoga|joga|pilates|stretch|mobilit|rehab|sila|silov|posilov|protah|strec/.test(
      typeNorm
    ) ||
    /posilov|sila|silov|gym|core|kruhak|cinky|boulder|lezeni|mobilit|protah|strec|stretch|joga|yoga|pilates|flexibil|rehab|kompenz|uvoln|cvic|shyby|klik|drep|bench|kettlebell|trx|kalisten|calisthen|bodyweight|zpevn|bricho|zada|ramen|hrazda|vybusn/.test(
      textNorm
    )
  ) {
    return 'strength';
  }

  return 'other';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseIsoDate(str) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str || ''));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function getPeriodRange(period, referenceDate = new Date()) {
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const start = new Date(end);

  if (period === '7d') {
    start.setDate(start.getDate() - 6);
    return { oldest: formatIsoDate(start), newest: formatIsoDate(end), label: 'Posledních 7 dní' };
  }
  if (period === '90d') {
    start.setDate(start.getDate() - 89);
    return { oldest: formatIsoDate(start), newest: formatIsoDate(end), label: 'Posledních 90 dní' };
  }
  if (period === 'season') {
    const seasonStart = new Date(end.getFullYear(), 0, 1);
    return {
      oldest: formatIsoDate(seasonStart),
      newest: formatIsoDate(end),
      label: `Sezóna ${end.getFullYear()}`,
    };
  }

  // Default: 30d
  start.setDate(start.getDate() - 29);
  return { oldest: formatIsoDate(start), newest: formatIsoDate(end), label: 'Posledních 30 dní' };
}

function buildDateAxis(oldest, newest) {
  const start = parseIsoDate(oldest);
  const end = parseIsoDate(newest);
  if (!start || !end || start > end) return [];

  const dates = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    dates.push(formatIsoDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

function extractActivityLoad(a) {
  const load = Number(a.icu_training_load ?? a.training_load ?? a.load ?? 0);
  if (Number.isFinite(load) && load > 0) return load;
  // Fallback estimate: ~42 load per hour if Intervals has no HR/power load
  const sec = Number(a.moving_time ?? a.elapsed_time ?? 0);
  if (Number.isFinite(sec) && sec > 0) {
    return Math.round((sec / 3600) * 42);
  }
  // Manual text-only workout (e.g. stretching/strength logged without timer)
  if (a.name || a.description) {
    return 20;
  }
  return 0;
}

function extractActivityHours(a) {
  const sec = Number(a.moving_time ?? a.elapsed_time ?? 0);
  return Number.isFinite(sec) && sec > 0 ? sec / 3600 : 0;
}

function extractActivityKm(a) {
  const meters = Number(a.distance ?? 0);
  return Number.isFinite(meters) && meters > 0 ? meters / 1000 : 0;
}

function computeStreak(activeDateSet, endDateStr) {
  const end = parseIsoDate(endDateStr);
  if (!end) return 0;

  let streak = 0;
  const cursor = new Date(end);
  // Allow streak to continue if user hasn't logged today yet but trained yesterday
  if (!activeDateSet.has(formatIsoDate(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDateSet.has(formatIsoDate(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function computeQuestReward(ev) {
  const isRace = /^RACE/i.test(String(ev.category || ''));
  const plannedLoad =
    Number(ev.icu_training_load || 0) > 0
      ? Number(ev.icu_training_load)
      : Math.round((Number(ev.moving_time || 3600) / 3600) * 48);

  const load = isRace ? 50 : Math.min(45, Math.max(15, Math.round(plannedLoad * 0.25)));
  const time = isRace ? 0.5 : 0.25;
  const distance = isRace ? 5 : 2;
  const sessions = 0.5;
  return { load, time, distance, sessions, isRace, plannedLoad: Math.round(plannedLoad) };
}

/**
 * Matches planned calendar workouts (quests) against completed activities.
 * Completed quests earn bonus points applied in the overall race ('all' layer).
 */
export function evaluatePlayerQuests(rawEvents, rawActivities, oldest, newest) {
  const events = Array.isArray(rawEvents) ? rawEvents : [];
  const activities = Array.isArray(rawActivities) ? rawActivities : [];

  const futureEndDate = parseIsoDate(newest) || new Date();
  futureEndDate.setDate(futureEndDate.getDate() + 10);
  const futureLimit = formatIsoDate(futureEndDate);

  const usedActivityIds = new Set();
  const byId = new Map();
  const byDate = new Map();

  for (const act of activities) {
    const d = String(act.date || act.start_date_local || '').slice(0, 10);
    if (!d) continue;
    if (act.id) byId.set(String(act.id), act);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(act);
  }

  const periodEvents = events
    .filter((e) => {
      const d = String(e.date || e.start_date_local || '').slice(0, 10);
      return d >= oldest && d <= newest;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const bonusByDay = new Map();
  const evaluatedPeriodQuests = [];
  let completedCount = 0;
  let totalBonusLoad = 0;
  let totalBonusTime = 0;
  let totalBonusDistance = 0;
  let totalBonusSessions = 0;

  for (const ev of periodEvents) {
    const day = String(ev.date || ev.start_date_local || '').slice(0, 10);
    const evLayer = classifySportLayer(ev.type, ev.name, ev.description);
    const reward = computeQuestReward(ev);

    let matchedAct = null;
    if (ev.paired_activity_id && byId.has(String(ev.paired_activity_id))) {
      const candidate = byId.get(String(ev.paired_activity_id));
      if (!usedActivityIds.has(candidate.id)) {
        matchedAct = candidate;
      }
    }

    if (!matchedAct) {
      const sameDayActs = byDate.get(day) || [];
      matchedAct =
        sameDayActs.find((a) => {
          if (a.id && usedActivityIds.has(a.id)) return false;
          const actLayer = classifySportLayer(a.type, a.name, a.description);
          return actLayer === evLayer || evLayer === 'other';
        }) ||
        sameDayActs.find((a) => !(a.id && usedActivityIds.has(a.id))) ||
        null;
    }

    const completed = Boolean(matchedAct);
    if (completed) {
      if (matchedAct.id) usedActivityIds.add(matchedAct.id);
      completedCount += 1;
      totalBonusLoad += reward.load;
      totalBonusTime += reward.time;
      totalBonusDistance += reward.distance;
      totalBonusSessions += reward.sessions;

      const cur = bonusByDay.get(day) || { load: 0, time: 0, distance: 0, sessions: 0 };
      cur.load += reward.load;
      cur.time += reward.time;
      cur.distance += reward.distance;
      cur.sessions += reward.sessions;
      bonusByDay.set(day, cur);
    }

    evaluatedPeriodQuests.push({
      id: ev.id,
      date: day,
      name: ev.name || ev.type || 'Plánovaný trénink',
      category: ev.category || 'WORKOUT',
      layer: evLayer,
      hours: Math.round((Number(ev.moving_time || 0) / 3600) * 10) / 10,
      plannedLoad: reward.plannedLoad,
      rewardLoad: reward.load,
      isRace: reward.isRace,
      completed,
    });
  }

  // Upcoming events: today (newest) through newest + 10 days
  const completedTodayIds = new Set(
    evaluatedPeriodQuests.filter((q) => q.date === newest && q.completed).map((q) => q.id)
  );
  const upcomingEvents = events
    .filter((e) => {
      const d = String(e.date || e.start_date_local || '').slice(0, 10);
      return d >= newest && d <= futureLimit;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((ev) => {
      const day = String(ev.date || ev.start_date_local || '').slice(0, 10);
      const evLayer = classifySportLayer(ev.type, ev.name, ev.description);
      const reward = computeQuestReward(ev);
      return {
        id: ev.id,
        date: day,
        name: ev.name || ev.type || 'Plánovaný trénink',
        category: ev.category || 'WORKOUT',
        layer: evLayer,
        hours: Math.round((Number(ev.moving_time || 0) / 3600) * 10) / 10,
        plannedLoad: reward.plannedLoad,
        rewardLoad: reward.load,
        isRace: reward.isRace,
        completed: completedTodayIds.has(ev.id),
      };
    });

  const total = periodEvents.length;
  return {
    completed: completedCount,
    total,
    completionRate: total > 0 ? Math.round((completedCount / total) * 100) : 0,
    bonusLoad: Math.round(totalBonusLoad),
    bonusTime: Math.round(totalBonusTime * 10) / 10,
    bonusDistance: Math.round(totalBonusDistance * 10) / 10,
    bonusSessions: Math.round(totalBonusSessions * 10) / 10,
    bonusByDay,
    recentQuests: evaluatedPeriodQuests.slice(-8).reverse(),
    upcomingEvents,
  };
}

/**
 * Builds the full race state for a room:
 * - Current standings with rank, score, gap to leader, layer breakdown, wellness (CTL/ATL/TSB)
 * - Quest stats & bonus boost in overall race ('all' layer)
 * - Upcoming team calendar plan
 * - Day-by-day cumulative frames for smooth animated race replay & overtaking
 */
export function buildRaceSnapshot(room, options = {}) {
  const layer = SPORT_LAYERS[options.layer] ? options.layer : 'water';
  const metric = METRICS[options.metric] ? options.metric : 'load';
  const period = ['7d', '30d', '90d', 'season'].includes(options.period) ? options.period : '30d';
  const referenceDate = options.referenceDate ? new Date(options.referenceDate) : new Date();

  const { oldest, newest, label: periodLabel } = getPeriodRange(period, referenceDate);
  const dates = buildDateAxis(oldest, newest);
  const allPlayers = Array.isArray(room.players) ? room.players : [];
  const players = allPlayers.filter((p) => !p.hidden);
  const hiddenPlayers = allPlayers
    .filter((p) => p.hidden)
    .map((p) => ({
      id: p.id,
      name: p.name,
      capNumber: p.capNumber || '1',
      color: p.color || '#0EA5E9',
      source: p.source || 'api',
      isDemo: Boolean(p.isDemo),
    }));

  // Per-player precomputation
  const playerSummaries = players.map((player) => {
    const rawActivities = Array.isArray(player.activities) ? player.activities : [];
    const rawWellness = Array.isArray(player.wellness) ? player.wellness : [];
    const rawEvents = Array.isArray(player.events) ? player.events : [];

    const periodActivities = rawActivities.filter((a) => {
      const d = String(a.date || a.start_date_local || '').slice(0, 10);
      return d >= oldest && d <= newest;
    });

    const questEval = evaluatePlayerQuests(rawEvents, rawActivities, oldest, newest);

    const layerStats = {
      water: { load: 0, time: 0, distance: 0, sessions: 0 },
      cycling: { load: 0, time: 0, distance: 0, sessions: 0 },
      strength: { load: 0, time: 0, distance: 0, sessions: 0 },
      running: { load: 0, time: 0, distance: 0, sessions: 0 },
      nordic: { load: 0, time: 0, distance: 0, sessions: 0 },
      other: { load: 0, time: 0, distance: 0, sessions: 0 },
      all: { load: 0, time: 0, distance: 0, sessions: 0 },
    };

    const dailyMap = new Map();
    const activeDates = new Set();

    for (const act of periodActivities) {
      const day = String(act.date || act.start_date_local || '').slice(0, 10);
      const actLayer = classifySportLayer(act.type, act.name, act.description);
      const load = extractActivityLoad(act);
      const hours = extractActivityHours(act);
      const km = extractActivityKm(act);

      layerStats.all.load += load;
      layerStats.all.time += hours;
      layerStats.all.distance += km;
      layerStats.all.sessions += 1;

      const bucket = layerStats[actLayer] || layerStats.other;
      bucket.load += load;
      bucket.time += hours;
      bucket.distance += km;
      bucket.sessions += 1;

      if (layer === 'all' || actLayer === layer) {
        activeDates.add(day);
        const cur = dailyMap.get(day) || { load: 0, time: 0, distance: 0, sessions: 0 };
        cur.load += load;
        cur.time += hours;
        cur.distance += km;
        cur.sessions += 1;
        dailyMap.set(day, cur);
      }
    }

    // Apply completed quest bonuses in Overall Race ('all') so fulfilled planned workouts propel the player ahead
    if (layer === 'all') {
      for (const [day, bonus] of questEval.bonusByDay.entries()) {
        const cur = dailyMap.get(day) || { load: 0, time: 0, distance: 0, sessions: 0 };
        cur.load += bonus.load;
        cur.time += bonus.time;
        cur.distance += bonus.distance;
        cur.sessions += bonus.sessions;
        dailyMap.set(day, cur);
      }
    }

    // Wellness map for CTL/ATL
    const wellnessByDay = new Map();
    let latestWellness = null;
    const sortedWellness = [...rawWellness]
      .filter((w) => w && (w.id || w.date))
      .sort((a, b) => String(a.id || a.date).localeCompare(String(b.id || b.date)));

    for (const w of sortedWellness) {
      const day = String(w.id || w.date).slice(0, 10);
      wellnessByDay.set(day, {
        ctl: Number(w.ctl || 0),
        atl: Number(w.atl || 0),
      });
      if (day <= newest) {
        latestWellness = {
          date: day,
          ctl: Math.round((Number(w.ctl || 0)) * 10) / 10,
          atl: Math.round((Number(w.atl || 0)) * 10) / 10,
          tsb: Math.round((Number(w.ctl || 0) - Number(w.atl || 0)) * 10) / 10,
        };
      }
    }

    // Build daily cumulative values
    const dailySeries = [];
    let runningTotal = 0;
    let lastKnownCtl = 0;

    // Seed lastKnownCtl from wellness right before oldest
    for (const w of sortedWellness) {
      const day = String(w.id || w.date).slice(0, 10);
      if (day < oldest && Number.isFinite(Number(w.ctl))) {
        lastKnownCtl = Number(w.ctl);
      }
    }

    for (const day of dates) {
      const dayData = dailyMap.get(day) || { load: 0, time: 0, distance: 0, sessions: 0 };
      const well = wellnessByDay.get(day);
      if (well && well.ctl > 0) {
        lastKnownCtl = well.ctl;
      }

      let dailyDelta = 0;
      let cumulative = 0;

      if (metric === 'ctl') {
        const prev = dailySeries.length > 0 ? dailySeries[dailySeries.length - 1].value : lastKnownCtl;
        cumulative = Math.round(lastKnownCtl * 10) / 10;
        dailyDelta = Math.round((cumulative - prev) * 10) / 10;
      } else {
        dailyDelta = dayData[metric] || 0;
        runningTotal += dailyDelta;
        cumulative = Math.round(runningTotal * 100) / 100;
      }

      dailySeries.push({
        date: day,
        value: cumulative,
        delta: Math.round(dailyDelta * 100) / 100,
      });
    }

    // Recent workouts in current layer
    const recentWorkouts = periodActivities
      .filter((a) => layer === 'all' || classifySportLayer(a.type, a.name, a.description) === layer)
      .sort((a, b) => String(b.date || b.start_date_local).localeCompare(String(a.date || a.start_date_local)))
      .slice(0, 6)
      .map((a) => ({
        date: String(a.date || a.start_date_local || '').slice(0, 10),
        name: a.name || a.type || 'Trénink',
        type: a.type || 'Workout',
        layer: classifySportLayer(a.type, a.name, a.description),
        load: Math.round(extractActivityLoad(a)),
        hours: Math.round(extractActivityHours(a) * 100) / 100,
        km: Math.round(extractActivityKm(a) * 10) / 10,
      }));

    // Dominant sport layer
    const dominantLayer = ['water', 'cycling', 'strength', 'running', 'nordic'].reduce(
      (best, key) => (layerStats[key].load > layerStats[best].load ? key : best),
      'water'
    );

    const finalValue = dailySeries.length > 0 ? dailySeries[dailySeries.length - 1].value : 0;

    return {
      id: player.id,
      name: player.name,
      capNumber: player.capNumber || '1',
      color: player.color || '#0EA5E9',
      source: player.source || 'api',
      isDemo: Boolean(player.isDemo),
      lastSyncedAt: player.lastSyncedAt || null,
      omittedStravaCount: player.omittedStravaCount || 0,
      score: Math.round(finalValue * 10) / 10,
      streak: computeStreak(activeDates, newest),
      dominantLayer,
      wellness: latestWellness || { ctl: 0, atl: 0, tsb: 0 },
      layerStats: {
        water: {
          load: Math.round(layerStats.water.load),
          time: Math.round(layerStats.water.time * 10) / 10,
          distance: Math.round(layerStats.water.distance * 10) / 10,
          sessions: layerStats.water.sessions,
        },
        cycling: {
          load: Math.round(layerStats.cycling.load),
          time: Math.round(layerStats.cycling.time * 10) / 10,
          distance: Math.round(layerStats.cycling.distance * 10) / 10,
          sessions: layerStats.cycling.sessions,
        },
        strength: {
          load: Math.round(layerStats.strength.load),
          time: Math.round(layerStats.strength.time * 10) / 10,
          distance: Math.round(layerStats.strength.distance * 10) / 10,
          sessions: layerStats.strength.sessions,
        },
        running: {
          load: Math.round(layerStats.running.load),
          time: Math.round(layerStats.running.time * 10) / 10,
          distance: Math.round(layerStats.running.distance * 10) / 10,
          sessions: layerStats.running.sessions,
        },
        nordic: {
          load: Math.round(layerStats.nordic.load),
          time: Math.round(layerStats.nordic.time * 10) / 10,
          distance: Math.round(layerStats.nordic.distance * 10) / 10,
          sessions: layerStats.nordic.sessions,
        },
        all: {
          load: Math.round(layerStats.all.load),
          time: Math.round(layerStats.all.time * 10) / 10,
          distance: Math.round(layerStats.all.distance * 10) / 10,
          sessions: layerStats.all.sessions,
        },
      },
      recentWorkouts,
      questStats: {
        completed: questEval.completed,
        total: questEval.total,
        completionRate: questEval.completionRate,
        bonusLoad: questEval.bonusLoad,
        bonusTime: questEval.bonusTime,
        bonusDistance: questEval.bonusDistance,
        bonusSessions: questEval.bonusSessions,
        bonusApplied: layer === 'all',
        recentQuests: questEval.recentQuests,
      },
      upcomingEvents: questEval.upcomingEvents,
      dailySeries,
    };
  });

  // Sort final standings
  const sortedPlayers = [...playerSummaries].sort(
    (a, b) => b.score - a.score || b.layerStats.all.load - a.layerStats.all.load || a.name.localeCompare(b.name, 'cs')
  );
  const leaderScore = sortedPlayers.length > 0 ? Math.max(sortedPlayers[0].score, 0.0001) : 1;

  const standings = sortedPlayers.map((p, idx) => ({
    ...p,
    rank: idx + 1,
    gapToLeader: idx === 0 ? 0 : Math.round((sortedPlayers[0].score - p.score) * 10) / 10,
    progress: sortedPlayers[0].score > 0 ? Math.min(1, Math.max(0, p.score / leaderScore)) : 0,
  }));

  // Build day-by-day replay timeline & detect overtakes
  const frames = [];
  const overtakes = [];
  const prevRanks = new Map();

  for (let i = 0; i < dates.length; i += 1) {
    const date = dates[i];
    const dayRows = playerSummaries.map((p) => {
      const point = p.dailySeries[i] || { value: 0, delta: 0 };
      return {
        playerId: p.id,
        name: p.name,
        value: Math.round(point.value * 10) / 10,
        delta: Math.round(point.delta * 10) / 10,
      };
    });

    dayRows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'cs'));
    const frameMax = dayRows.length > 0 ? Math.max(dayRows[0].value, 0) : 0;
    // Blend frame max with overall leader score so boats advance down the course naturally
    const denom = Math.max(leaderScore, frameMax, 1);

    const frameOvertakes = [];
    const entries = dayRows.map((row, idx) => {
      const rank = idx + 1;
      const prevRank = prevRanks.get(row.playerId);

      if (prevRank !== undefined && rank < prevRank && row.value > 0) {
        const passed = dayRows[idx + 1];
        const event = {
          date,
          frameIndex: i,
          playerId: row.playerId,
          playerName: row.name,
          fromRank: prevRank,
          toRank: rank,
          passedName: passed ? passed.name : null,
          value: row.value,
        };
        overtakes.push(event);
        frameOvertakes.push(event);
      }

      prevRanks.set(row.playerId, rank);
      return {
        playerId: row.playerId,
        rank,
        value: row.value,
        delta: row.delta,
        progress: row.value > 0 ? Math.min(1, row.value / denom) : 0,
      };
    });

    frames.push({
      date,
      entries,
      overtakes: frameOvertakes,
    });
  }

  // Strip dailySeries from standings payload to keep response compact
  const compactStandings = standings.map(({ dailySeries, ...rest }) => rest);

  // Team totals for the selected layer
  const teamTotals = compactStandings.reduce(
    (acc, p) => {
      const ls = p.layerStats[layer] || p.layerStats.all;
      acc.load += ls.load;
      acc.time += ls.time;
      acc.distance += ls.distance;
      acc.sessions += ls.sessions;
      return acc;
    },
    { load: 0, time: 0, distance: 0, sessions: 0 }
  );

  // Aggregated upcoming team calendar plan (today + next 10 days)
  const teamPlan = [];
  for (const p of compactStandings) {
    for (const ev of p.upcomingEvents || []) {
      teamPlan.push({
        ...ev,
        playerId: p.id,
        playerName: p.name,
        capNumber: p.capNumber,
        color: p.color,
      });
    }
  }
  teamPlan.sort(
    (a, b) =>
      String(a.date).localeCompare(String(b.date)) ||
      Number(b.isRace) - Number(a.isRace) ||
      a.playerName.localeCompare(b.playerName, 'cs')
  );

  // Aggregated 'Rozhodování' canoe polo tactical A/B situations
  const decisions = buildDecisionsBoard(room, players, oldest, newest);

  // Aggregated statistics: TSS curves, form vs fatigue, consistency heatmap & training buddies
  const stats = buildTrainingStats(players, dates, oldest, newest, layer, period);

  const syncablePlayers = players.filter((p) => !p.isDemo && (p.source === 'api' || p.source === 'followed'));
  let latestSyncedAt = null;
  for (const p of syncablePlayers) {
    if (p.lastSyncedAt && (!latestSyncedAt || String(p.lastSyncedAt) > String(latestSyncedAt))) {
      latestSyncedAt = p.lastSyncedAt;
    }
  }

  return {
    room: {
      code: room.code,
      name: room.name,
      createdAt: room.createdAt,
      isDemo: Boolean(room.isDemo),
      hasTeamApiKey: Boolean(room.encryptedTeamApiKey || process.env.INTERVALS_TEAM_API_KEY),
      hasAdminToken: Boolean(
        room.roomAdminToken ||
          (Array.isArray(room.roomAdminTokenHashes) && room.roomAdminTokenHashes.length > 0)
      ),
      hasSyncablePlayers: syncablePlayers.length > 0,
      lastSyncedAt: latestSyncedAt,
      playerCount: players.length,
      hiddenCount: hiddenPlayers.length,
    },
    config: {
      layer,
      layerMeta: SPORT_LAYERS[layer],
      metric,
      metricMeta: METRICS[metric],
      period,
      periodLabel,
      oldest,
      newest,
    },
    teamTotals: {
      load: Math.round(teamTotals.load),
      time: Math.round(teamTotals.time * 10) / 10,
      distance: Math.round(teamTotals.distance * 10) / 10,
      sessions: teamTotals.sessions,
    },
    standings: compactStandings,
    hiddenPlayers,
    frames,
    overtakes: overtakes.slice(-24),
    teamPlan,
    decisions,
    stats,
  };
}

export function isDecisionItem(item) {
  if (!item) return false;
  if (/rozhodov/.test(normalizeText(item.name || ''))) return true;
  return /modelova\s+situace/.test(normalizeText(item.description || ''));
}

export function stripPlayerAnswerFromPrompt(rawDescription) {
  const full = String(rawDescription || '').trim();
  if (!full) return '';

  const promptStartPatterns = [
    /(?:^|\n)\s*(Samostatn[ěe],\s*bez)/i,
    /(?:^|\n)\s*(Modelov[áa]\s+situace\s*:)/i,
    /(?:^|\n)\s*(Rozhodov[áa]n[íi]\s*\n\s*[-•])/i,
    /(?:^|\n)\s*(Rozhodnut[íi]\s*\n\s*[-•])/i,
  ];

  for (const rx of promptStartPatterns) {
    const m = rx.exec(full);
    if (m && m.index > 0) {
      const prefix = full.slice(0, m.index).trim();
      if (
        /^(?:moje\s+volba|volba\s*[:=-]?\s*[ab]\b|odpov[ěe][ďd]|mo[žz]nost\s*[ab]\b|varianta\s*[ab]\b|\[intervals\s+arena)/i.test(
          prefix
        ) ||
        /(?:^|\n)\s*(?:moje\s+volba|pokyn\s+spoluhr[áa][čc]i|zd[ůu]vodn[ěe]n[íi])\s*[:=-]/i.test(prefix)
      ) {
        const matchStart = m.index + m[0].indexOf(m[1]);
        return full.slice(matchStart).trim();
      }
    }
  }

  return full;
}

export function splitDecisionDescription(rawDescription) {
  const full = stripPlayerAnswerFromPrompt(rawDescription);
  if (!full) return { promptText: '', coachControl: '' };

  // Split out coach's official answer key ("Kontrola až po vlastní odpovědi: ...")
  // so players don't see spoilers before submitting their own A/B decision.
  const match = /(Kontrola\s+a[žz]\s+po\s+vlastn[ií]\s+odpov[ěe]di\s*:|Kontrola\s*:)/i.exec(full);
  if (!match) {
    return { promptText: full, coachControl: '' };
  }

  const idx = match.index;
  const before = full.slice(0, idx).trim();
  const afterAll = full.slice(idx + match[0].length).trim();

  // Keep any trailing workout instructions (e.g. "\n\nRozhodnutí\n- 1m ...") out of coachControl if separated by blank line
  const parts = afterAll.split(/\n\s*\n/);
  const coachControl = (parts[0] || '').trim();
  const trailing = parts.slice(1).join('\n\n').trim();
  const promptText = trailing ? `${before}\n\n${trailing}` : before;

  return { promptText, coachControl };
}

export function makeDecisionKey(name, date) {
  const slug = normalizeText(name || 'rozhodovani')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${String(date || '').slice(0, 10)}:${slug}`;
}

export function cleanIntervalsDecisionAnswer(rawDesc, promptDesc = '') {
  let text = String(rawDesc || '').trim();
  if (!text) return '';

  // Remove repeated coach prompt appended by Intervals.icu "Mark done"
  const cutPatterns = [
    /\n{1,}\s*Samostatn[ěe],\s*bez/i,
    /\n{1,}\s*Modelov[áa]\s+situace\s*:/i,
    /\n{1,}\s*Rozhodov[áa]n[íi]\s*\n\s*[-•]/i,
    /\n{1,}\s*Rozhodnut[íi]\s*\n\s*[-•]/i,
    /\n{1,}\s*Odesl[áa]no\s+p[řr]es\s+Intervals\s+Arena/i,
  ];

  for (const rx of cutPatterns) {
    const m = rx.exec(text);
    if (m && m.index > 0) {
      text = text.slice(0, m.index).trim();
    }
  }

  // Also strip if the exact first line of the coach prompt appears verbatim later in the text
  const firstPromptLine = String(promptDesc || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length >= 20);
  if (firstPromptLine) {
    const idx = text.indexOf(firstPromptLine);
    if (idx > 0) {
      text = text.slice(0, idx).trim();
    }
  }

  return text;
}

function parseChoiceFromText(text) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  if (/(?:moje\s+)?(?:volba|moznost|možnost|varianta|odpoved|odpověď)\s*[:=-]?\s*a\b/i.test(clean)) return 'A';
  if (/(?:moje\s+)?(?:volba|moznost|možnost|varianta|odpoved|odpověď)\s*[:=-]?\s*b\b/i.test(clean)) return 'B';
  if (/^\s*a[\s),.:-]/i.test(clean) || /^\s*a$/i.test(clean)) return 'A';
  if (/^\s*b[\s),.:-]/i.test(clean) || /^\s*b$/i.test(clean)) return 'B';
  return null;
}

function slugifyDecisionName(name) {
  return normalizeText(name || 'rozhodovani')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function buildDecisionsBoard(room, players, _oldest, newest) {
  const entries = [];
  const entriesBySlug = new Map();
  const storedAnswers =
    room.decisionAnswers && typeof room.decisionAnswers === 'object' ? room.decisionAnswers : {};

  const CLUSTER_WINDOW_MS = 21 * 86400000;

  const findOrCreateDecision = (name, dateStr, meta) => {
    const slug = slugifyDecisionName(name);
    const dateMs = (parseIsoDate(dateStr) || new Date()).getTime();
    const bucket = entriesBySlug.get(slug) || [];

    const cleanMetaDesc = stripPlayerAnswerFromPrompt(meta.description || '');
    let entry = bucket.find((e) => Math.abs(e.anchorMs - dateMs) <= CLUSTER_WINDOW_MS) || null;
    if (!entry) {
      const key = bucket.length === 0 ? `dec:${slug}` : `dec:${slug}:${bucket.length + 1}`;
      entry = {
        key,
        slug,
        anchorMs: dateMs,
        dateVotes: new Map(),
        date: dateStr,
        name,
        description: cleanMetaDesc,
        type: meta.type || 'Other',
        moving_time: meta.moving_time || 480,
        answersMap: new Map(),
        playerEvents: {},
      };
      bucket.push(entry);
      entriesBySlug.set(slug, bucket);
      entries.push(entry);
    }

    entry.dateVotes.set(dateStr, (entry.dateVotes.get(dateStr) || 0) + 1);

    // Prefer the longest clean (non-answer-prefixed) prompt description from planned events
    if (cleanMetaDesc && cleanMetaDesc.length > entry.description.length && meta.isEvent) {
      entry.description = cleanMetaDesc;
    }
    return entry;
  };

  for (const p of players) {
    const events = Array.isArray(p.events) ? p.events : [];
    for (const ev of events) {
      if (!isDecisionItem(ev)) continue;
      const d = String(ev.date || ev.start_date_local || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const entry = findOrCreateDecision(ev.name, d, {
        description: ev.description || '',
        type: ev.type || 'Other',
        moving_time: ev.moving_time || 480,
        isEvent: true,
      });
      // Preserve each player's own personal event ID & date (never moves their calendar)
      entry.playerEvents[p.id] = {
        id: ev.id,
        date: d,
        name: ev.name,
        type: ev.type || 'Other',
        moving_time: ev.moving_time || 480,
      };
    }

    // Detect answers already submitted directly in Intervals.icu via completed activities
    const activities = Array.isArray(p.activities) ? p.activities : [];
    for (const act of activities) {
      if (!isDecisionItem(act)) continue;
      const d = String(act.date || act.start_date_local || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const entry = findOrCreateDecision(act.name, d, {
        description: '',
        type: act.type || 'Other',
        moving_time: act.moving_time || 480,
        isEvent: false,
      });
      if (!entry.answersMap.has(p.id)) {
        const cleaned = cleanIntervalsDecisionAnswer(act.description, entry.description);
        const choice = parseChoiceFromText(cleaned);
        entry.answersMap.set(p.id, {
          playerId: p.id,
          playerName: p.name,
          capNumber: p.capNumber || '1',
          color: p.color || '#0EA5E9',
          choice: choice || '✓',
          reason: cleaned || 'Splněno v Intervals.icu',
          answeredAt: `${d}T12:00:00Z`,
          syncedToIntervals: true,
          source: 'intervals',
        });
      }
    }
  }

  // Overlay answers submitted via Intervals Arena (supports both new dec:<slug> and legacy YYYY-MM-DD:<slug> keys)
  const entryByKey = new Map(entries.map((e) => [e.key, e]));
  const playerById = new Map(players.map((p) => [p.id, p]));
  for (const [storedKey, perPlayer] of Object.entries(storedAnswers)) {
    if (!perPlayer || typeof perPlayer !== 'object') continue;
    let entry = entryByKey.get(storedKey) || null;
    if (!entry) {
      const legacyMatch = /^(\d{4}-\d{2}-\d{2}):(.+)$/.exec(storedKey);
      if (legacyMatch) {
        const legacyMs = (parseIsoDate(legacyMatch[1]) || new Date()).getTime();
        const legacyBucket = entriesBySlug.get(legacyMatch[2]) || [];
        entry =
          legacyBucket.find((e) => Math.abs(e.anchorMs - legacyMs) <= CLUSTER_WINDOW_MS) ||
          legacyBucket[0] ||
          null;
      }
    }
    if (!entry) continue;

    for (const [playerId, ans] of Object.entries(perPlayer)) {
      const p = playerById.get(playerId);
      if (!p || !ans) continue;
      entry.answersMap.set(playerId, {
        playerId: p.id,
        playerName: p.name,
        capNumber: p.capNumber || '1',
        color: p.color || '#0EA5E9',
        choice: ans.choice || 'A',
        reason: ans.reason || '',
        answeredAt: ans.answeredAt || new Date().toISOString(),
        syncedToIntervals: Boolean(ans.syncedToIntervals),
        source: 'arena',
      });
    }
  }

  function getIsoWeekStartMs(dateStr) {
    const d = parseIsoDate(dateStr) || new Date();
    const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
    utc.setUTCDate(utc.getUTCDate() - (dayNum - 1));
    return utc.getTime();
  }

  const currentWeekStartMs = getIsoWeekStartMs(newest);

  return entries
    .map((entry) => {
      // Pick the most common date among teammates (tie-break: earliest date)
      let canonicalDate = entry.date;
      let bestVotes = -1;
      for (const [d, count] of entry.dateVotes.entries()) {
        if (count > bestVotes || (count === bestVotes && d < canonicalDate)) {
          bestVotes = count;
          canonicalDate = d;
        }
      }

      const answers = [...entry.answersMap.values()].sort((a, b) =>
        String(b.answeredAt).localeCompare(String(a.answeredAt))
      );
      const votesA = answers.filter((a) => a.choice === 'A').length;
      const votesB = answers.filter((a) => a.choice === 'B').length;
      const { promptText, coachControl } = splitDecisionDescription(entry.description);
      const entryWeekStartMs = getIsoWeekStartMs(canonicalDate);
      const weekOffset = Math.round((entryWeekStartMs - currentWeekStartMs) / (7 * 86400000));
      return {
        key: entry.key,
        date: canonicalDate,
        weekOffset,
        name: entry.name,
        description: promptText,
        coachControl,
        type: entry.type,
        moving_time: entry.moving_time,
        votesA,
        votesB,
        totalVotes: answers.length,
        answers,
        playerEvents: entry.playerEvents,
      };
    })
    .sort((a, b) => {
      const absDiff = Math.abs(a.weekOffset) - Math.abs(b.weekOffset);
      if (absDiff !== 0) return absDiff;
      if (a.weekOffset !== b.weekOffset) return a.weekOffset - b.weekOffset;
      return String(a.date).localeCompare(String(b.date));
    })
    .slice(0, 60);
}

function parseStartMinutes(act) {
  const raw = String(act?.start_date_local || act?.start_date || '').trim();
  const match = raw.match(/T(\d{2}):(\d{2})/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh > 23 || mm > 59) return null;
  return hh * 60 + mm;
}

function formatClockFromMinutes(totalMin) {
  if (totalMin === null || totalMin === undefined) return null;
  const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
  const mm = String(Math.round(totalMin % 60)).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Estimates which teammates train together most often by comparing activities on the same day:
 * - Same sport layer (or exact activity type for 'other')
 * - Approximate start time / interval overlap (when start_date_local timestamps exist) AND duration similarity
 * - Optional distance check ONLY when both athletes recorded distance (> 300 m)
 */
export function computeTrainingBuddies(players, oldest, newest, layer = 'all') {
  const preparedPlayers = [];
  let activitiesWithTimestamp = 0;
  let totalConsidered = 0;

  for (const player of players) {
    const rawActivities = Array.isArray(player.activities) ? player.activities : [];
    const byDate = new Map();

    for (const act of rawActivities) {
      if (!act || isDecisionItem(act)) continue;
      const date = String(act.date || act.start_date_local || '').slice(0, 10);
      if (!date || date < oldest || date > newest) continue;

      const actLayer = classifySportLayer(act.type, act.name, act.description);
      if (layer !== 'all' && actLayer !== layer) continue;

      const durationSec = Number(act.moving_time ?? act.elapsed_time ?? 0) || 0;
      const distanceM = Number(act.distance ?? 0) || 0;
      const load = extractActivityLoad(act);
      // Skip tiny non-workout notes
      if (durationSec < 300 && distanceM < 500 && load <= 0) continue;

      const startMin = parseStartMinutes(act);
      totalConsidered += 1;
      if (startMin !== null) activitiesWithTimestamp += 1;

      const entry = {
        id: String(act.id || `${date}-${byDate.size}-${Math.random()}`),
        date,
        startMin,
        durationMin: durationSec > 0 ? durationSec / 60 : 45,
        distanceM,
        layer: actLayer,
        rawType: normalizeText(act.type || ''),
        name: act.name || act.type || 'Trénink',
      };
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push(entry);
    }

    preparedPlayers.push({
      id: player.id,
      name: player.name,
      capNumber: player.capNumber || '1',
      color: player.color || '#0EA5E9',
      byDate,
    });
  }

  const pairResults = [];

  for (let i = 0; i < preparedPlayers.length; i += 1) {
    for (let j = i + 1; j < preparedPlayers.length; j += 1) {
      const pA = preparedPlayers[i];
      const pB = preparedPlayers[j];

      const matchedSessions = [];
      const sportBreakdown = {};
      let exactTimeMatches = 0;
      let distanceMatches = 0;
      let totalSharedMin = 0;

      for (const [date, listA] of pA.byDate.entries()) {
        const listB = pB.byDate.get(date);
        if (!listB || listB.length === 0) continue;

        const candidates = [];
        for (let ai = 0; ai < listA.length; ai += 1) {
          for (let bi = 0; bi < listB.length; bi += 1) {
            const a = listA[ai];
            const b = listB[bi];

            // 1. Sport / activity type compatibility
            if (a.layer !== 'other' || b.layer !== 'other') {
              if (a.layer !== b.layer) continue;
            } else if (!a.rawType || a.rawType !== b.rawType) {
              continue;
            }

            // 2. Start-time proximity / overlap (when both have timestamps)
            const hasBothTimes = a.startMin !== null && b.startMin !== null;
            let timeQuality = 0.65;
            if (hasBothTimes) {
              const startDiff = Math.abs(a.startMin - b.startMin);
              const aEnd = a.startMin + Math.max(15, a.durationMin);
              const bEnd = b.startMin + Math.max(15, b.durationMin);
              const overlapMin = Math.max(0, Math.min(aEnd, bEnd) - Math.max(a.startMin, b.startMin));
              const minDur = Math.max(10, Math.min(a.durationMin, b.durationMin));
              const passesStart = startDiff <= 45 || overlapMin >= Math.min(25, minDur * 0.5);
              if (!passesStart) continue;
              timeQuality = Math.max(0.5, 1 - startDiff / 60) + (overlapMin > 0 ? 0.25 : 0);
            }

            // 3. Duration similarity
            const durDiff = Math.abs(a.durationMin - b.durationMin);
            const maxDur = Math.max(a.durationMin, b.durationMin, 1);
            const durRatio = durDiff / maxDur;
            if (hasBothTimes) {
              if (durRatio > 0.45 && durDiff > 25) continue;
            } else if (durRatio > 0.25 && durDiff > 15) {
              continue;
            }
            const durQuality = Math.max(0.2, 1 - durRatio);

            // 4. Optional distance check (only if both actually recorded km)
            const hasBothDist = a.distanceM >= 300 && b.distanceM >= 300;
            let distanceMatched = false;
            let distQuality = 0;
            if (hasBothDist) {
              const distDiff = Math.abs(a.distanceM - b.distanceM);
              const maxDist = Math.max(a.distanceM, b.distanceM, 1);
              const distRatio = distDiff / maxDist;
              if (distRatio > 0.35 && distDiff > 2500) continue;
              distanceMatched = true;
              distQuality = Math.max(0.2, 1 - distRatio) * 0.5;
            }

            const score = timeQuality + durQuality + distQuality;
            candidates.push({ ai, bi, a, b, score, exactTimeMatched: hasBothTimes, distanceMatched });
          }
        }

        // Greedy 1-to-1 matching on this date
        candidates.sort((x, y) => y.score - x.score);
        const usedA = new Set();
        const usedB = new Set();
        for (const cand of candidates) {
          if (usedA.has(cand.ai) || usedB.has(cand.bi)) continue;
          usedA.add(cand.ai);
          usedB.add(cand.bi);

          const avgDurMin = Math.round((cand.a.durationMin + cand.b.durationMin) / 2);
          const avgKm =
            cand.distanceMatched
              ? Math.round(((cand.a.distanceM + cand.b.distanceM) / 2000) * 10) / 10
              : null;
          const startTime =
            cand.exactTimeMatched
              ? formatClockFromMinutes(Math.round((cand.a.startMin + cand.b.startMin) / 2))
              : formatClockFromMinutes(cand.a.startMin ?? cand.b.startMin);

          totalSharedMin += avgDurMin;
          if (cand.exactTimeMatched) exactTimeMatches += 1;
          if (cand.distanceMatched) distanceMatches += 1;
          sportBreakdown[cand.a.layer] = (sportBreakdown[cand.a.layer] || 0) + 1;

          matchedSessions.push({
            date,
            layer: cand.a.layer,
            sportLabel: SPORT_LAYERS[cand.a.layer]?.shortLabel || 'Ostatní',
            startTime,
            durationMin: avgDurMin,
            km: avgKm,
            exactTimeMatched: cand.exactTimeMatched,
            distanceMatched: cand.distanceMatched,
            nameA: cand.a.name,
            nameB: cand.b.name,
          });
        }
      }

      if (matchedSessions.length > 0) {
        matchedSessions.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const topSport = Object.entries(sportBreakdown).sort((a, b) => b[1] - a[1])[0]?.[0] || 'all';
        pairResults.push({
          playerA: { id: pA.id, name: pA.name, capNumber: pA.capNumber, color: pA.color },
          playerB: { id: pB.id, name: pB.name, capNumber: pB.capNumber, color: pB.color },
          sharedCount: matchedSessions.length,
          sharedHours: Math.round((totalSharedMin / 60) * 10) / 10,
          exactTimeMatches,
          distanceMatches,
          sportBreakdown,
          topSport,
          recentShared: matchedSessions.slice(0, 4),
        });
      }
    }
  }

  pairResults.sort(
    (a, b) =>
      b.sharedCount - a.sharedCount ||
      b.sharedHours - a.sharedHours ||
      b.exactTimeMatches - a.exactTimeMatches
  );

  // Build per-player buddy rankings
  const perPlayerMap = new Map();
  for (const p of preparedPlayers) {
    perPlayerMap.set(p.id, {
      playerId: p.id,
      name: p.name,
      capNumber: p.capNumber,
      color: p.color,
      buddies: [],
    });
  }
  for (const pair of pairResults) {
    perPlayerMap.get(pair.playerA.id)?.buddies.push({
      id: pair.playerB.id,
      name: pair.playerB.name,
      capNumber: pair.playerB.capNumber,
      color: pair.playerB.color,
      sharedCount: pair.sharedCount,
      sharedHours: pair.sharedHours,
      topSport: pair.topSport,
    });
    perPlayerMap.get(pair.playerB.id)?.buddies.push({
      id: pair.playerA.id,
      name: pair.playerA.name,
      capNumber: pair.playerA.capNumber,
      color: pair.playerA.color,
      sharedCount: pair.sharedCount,
      sharedHours: pair.sharedHours,
      topSport: pair.topSport,
    });
  }

  const perPlayer = [...perPlayerMap.values()]
    .map((entry) => {
      entry.buddies.sort((a, b) => b.sharedCount - a.sharedCount || b.sharedHours - a.sharedHours);
      return {
        ...entry,
        bestBuddy: entry.buddies[0] || null,
      };
    })
    .filter((entry) => entry.bestBuddy !== null)
    .sort((a, b) => b.bestBuddy.sharedCount - a.bestBuddy.sharedCount);

  return {
    hasTimestampData: totalConsidered === 0 || activitiesWithTimestamp / totalConsidered >= 0.4,
    totalSharedSessions: pairResults.reduce((acc, p) => acc + p.sharedCount, 0),
    pairs: pairResults.slice(0, 24),
    perPlayer,
  };
}

function classifyFormZone(ctl, atl, tsb) {
  if ((ctl || 0) <= 0 && (atl || 0) <= 0) {
    return { zone: 'nodata', label: 'Bez wellness dat', tone: 'muted' };
  }
  if (tsb > 20) {
    return { zone: 'transition', label: 'Odpočinek / Přechod', tone: 'transition' };
  }
  if (tsb >= 5) {
    return { zone: 'fresh', label: 'Svěží · Závodní forma', tone: 'fresh' };
  }
  if (tsb >= -10) {
    return { zone: 'neutral', label: 'Vyváženo', tone: 'neutral' };
  }
  if (tsb >= -25) {
    return { zone: 'optimal', label: 'Optimální trénink', tone: 'optimal' };
  }
  return { zone: 'fatigue', label: 'Vysoká únava', tone: 'fatigue' };
}

/**
 * Computes Fitness (CTL), Fatigue (ATL), Form (TSB = CTL - ATL), and 7-day CTL trend per player.
 */
export function computeFormStatus(players, newest) {
  const refDate = parseIsoDate(newest) || new Date();
  const prev7 = new Date(refDate);
  prev7.setDate(prev7.getDate() - 7);
  const prev7Str = formatIsoDate(prev7);

  const rows = players.map((player) => {
    const rawWellness = Array.isArray(player.wellness) ? player.wellness : [];
    const sorted = rawWellness
      .filter((w) => w && (w.id || w.date))
      .map((w) => ({
        date: String(w.id || w.date).slice(0, 10),
        ctl: Number(w.ctl || 0) || 0,
        atl: Number(w.atl || 0) || 0,
      }))
      .filter((w) => w.date <= newest)
      .sort((a, b) => a.date.localeCompare(b.date));

    const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
    let ctl7dAgo = null;
    for (const entry of sorted) {
      if (entry.date <= prev7Str) {
        ctl7dAgo = entry.ctl;
      }
    }

    const ctl = latest ? Math.round(latest.ctl * 10) / 10 : 0;
    const atl = latest ? Math.round(latest.atl * 10) / 10 : 0;
    const tsb = Math.round((ctl - atl) * 10) / 10;
    const ctlDelta7d =
      latest && ctl7dAgo !== null ? Math.round((ctl - ctl7dAgo) * 10) / 10 : null;
    const formMeta = classifyFormZone(ctl, atl, tsb);

    return {
      playerId: player.id,
      name: player.name,
      capNumber: player.capNumber || '1',
      color: player.color || '#0EA5E9',
      date: latest?.date || null,
      ctl,
      atl,
      tsb,
      ctlDelta7d,
      zone: formMeta.zone,
      zoneLabel: formMeta.label,
      zoneTone: formMeta.tone,
    };
  });

  rows.sort((a, b) => b.ctl - a.ctl || b.tsb - a.tsb || a.name.localeCompare(b.name, 'cs'));

  const summary = {
    fresh: rows.filter((r) => r.zone === 'fresh' || r.zone === 'transition').length,
    neutral: rows.filter((r) => r.zone === 'neutral').length,
    optimal: rows.filter((r) => r.zone === 'optimal').length,
    fatigue: rows.filter((r) => r.zone === 'fatigue').length,
  };

  return { rows, summary };
}

/**
 * Builds a Monday–Sunday calendar consistency heatmap covering recent weeks + 2 upcoming weeks,
 * combining completed workouts (TSS intensity) with subtle planned workouts from Intervals.icu.
 */
export function computeConsistencyHeatmap(players, newest, layer = 'all', period = '30d') {
  const todayDate = parseIsoDate(newest) || new Date();
  const todayIso = formatIsoDate(todayDate);

  // Align current week's Monday (Mon=0 .. Sun=6)
  const dow = (todayDate.getDay() + 6) % 7;
  const currentWeekMon = new Date(todayDate);
  currentWeekMon.setDate(currentWeekMon.getDate() - dow);

  const pastWeeks = period === '90d' || period === 'season' ? 14 : 11;
  const futureWeeks = 2; // current week remainder + 2 full upcoming weeks

  const startDateObj = new Date(currentWeekMon);
  startDateObj.setDate(startDateObj.getDate() - pastWeeks * 7);

  const endDateObj = new Date(currentWeekMon);
  endDateObj.setDate(endDateObj.getDate() + (futureWeeks + 1) * 7 - 1);

  const startDate = formatIsoDate(startDateObj);
  const endDate = formatIsoDate(endDateObj);
  const dates = buildDateAxis(startDate, endDate);

  const teamMap = new Map();
  const byPlayer = {};

  const ensureCell = (map, day) => {
    let cell = map.get(day);
    if (!cell) {
      cell = {
        tss: 0,
        hours: 0,
        count: 0,
        workouts: [],
        plannedCount: 0,
        plannedTss: 0,
        plannedNames: [],
        plannedKeys: new Set(),
        hasRace: false,
      };
      map.set(day, cell);
    }
    return cell;
  };

  for (const player of players) {
    const pMap = new Map();
    const rawActivities = Array.isArray(player.activities) ? player.activities : [];
    const rawEvents = Array.isArray(player.events) ? player.events : [];

    for (const act of rawActivities) {
      if (!act || isDecisionItem(act)) continue;
      const day = String(act.date || act.start_date_local || '').slice(0, 10);
      if (!day || day < startDate || day > endDate) continue;
      const actLayer = classifySportLayer(act.type, act.name, act.description);
      if (layer !== 'all' && actLayer !== layer) continue;

      const load = extractActivityLoad(act);
      const hours = extractActivityHours(act);
      const spLabel = SPORT_LAYERS[actLayer]?.shortLabel || 'Trénink';
      const wLabel = `${spLabel}${load > 0 ? ` · ${Math.round(load)} TSS` : ''}`;

      const pc = ensureCell(pMap, day);
      pc.tss += load;
      pc.hours += hours;
      pc.count += 1;
      if (pc.workouts.length < 3) pc.workouts.push(wLabel);

      const tc = ensureCell(teamMap, day);
      tc.tss += load;
      tc.hours += hours;
      tc.count += 1;
    }

    for (const ev of rawEvents) {
      if (!ev || isDecisionItem(ev)) continue;
      const day = String(ev.date || ev.start_date_local || '').slice(0, 10);
      if (!day || day < startDate || day > endDate) continue;
      const evLayer = classifySportLayer(ev.type, ev.name, ev.description);
      if (layer !== 'all' && evLayer !== layer) continue;

      const estTss = Number(ev.icu_training_load || ev.load || 0) || 0;
      const cleanName = String(ev.name || SPORT_LAYERS[evLayer]?.shortLabel || 'Plánovaný trénink')
        .replace(/^plán:\s*/i, '')
        .trim();
      const isRace = /^RACE_/i.test(String(ev.category || ''));
      const normKey = `${evLayer}:${normalizeText(cleanName).slice(0, 40)}`;

      const pc = ensureCell(pMap, day);
      pc.plannedCount += 1;
      pc.plannedTss += estTss;
      if (isRace) pc.hasRace = true;
      if (!pc.plannedKeys.has(normKey) && pc.plannedNames.length < 3) {
        pc.plannedKeys.add(normKey);
        pc.plannedNames.push(cleanName);
      }

      const tc = ensureCell(teamMap, day);
      if (!tc.plannedKeys.has(normKey)) {
        tc.plannedKeys.add(normKey);
        tc.plannedCount += 1;
        tc.plannedTss += estTss;
        if (tc.plannedNames.length < 3) tc.plannedNames.push(cleanName);
      }
      if (isRace) tc.hasRace = true;
    }

    const compactPlayerDays = {};
    for (const [day, c] of pMap.entries()) {
      compactPlayerDays[day] = {
        tss: Math.round(c.tss),
        hours: Math.round(c.hours * 10) / 10,
        count: c.count,
        workouts: c.workouts,
        plannedCount: c.plannedCount,
        plannedTss: Math.round(c.plannedTss),
        plannedNames: c.plannedNames,
        hasRace: c.hasRace,
      };
    }
    byPlayer[player.id] = compactPlayerDays;
  }

  const teamDays = {};
  for (const [day, c] of teamMap.entries()) {
    teamDays[day] = {
      tss: Math.round(c.tss),
      hours: Math.round(c.hours * 10) / 10,
      count: c.count,
      plannedCount: c.plannedCount,
      plannedTss: Math.round(c.plannedTss),
      plannedNames: c.plannedNames,
      hasRace: c.hasRace,
    };
  }

  return {
    startDate,
    endDate,
    today: todayIso,
    dates,
    teamDays,
    byPlayer,
  };
}

/**
 * Builds team statistics for the 'Statistiky' tab:
 * - Per-player volume breakdown (for pie/donut chart)
 * - Daily, cumulative, and 7-day rolling TSS curves over time
 * - Fitness vs. fatigue status (CTL / ATL / TSB)
 * - Consistency heatmap calendar with subtle planned workouts
 * - Training buddies affinity matrix
 */
export function buildTrainingStats(players, dates, oldest, newest, layer = 'all', period = '30d') {
  const series = players
    .map((player) => {
      const rawActivities = Array.isArray(player.activities) ? player.activities : [];
      const dailyTssMap = new Map();
      let totalTss = 0;
      let totalHours = 0;
      let totalDistance = 0;
      let totalSessions = 0;

      for (const act of rawActivities) {
        if (!act || isDecisionItem(act)) continue;
        const day = String(act.date || act.start_date_local || '').slice(0, 10);
        if (!day || day < oldest || day > newest) continue;
        const actLayer = classifySportLayer(act.type, act.name, act.description);
        if (layer !== 'all' && actLayer !== layer) continue;

        const load = extractActivityLoad(act);
        const hours = extractActivityHours(act);
        const km = extractActivityKm(act);
        totalTss += load;
        totalHours += hours;
        totalDistance += km;
        totalSessions += 1;
        dailyTssMap.set(day, (dailyTssMap.get(day) || 0) + load);
      }

      const dailyTss = [];
      const cumulativeTss = [];
      const rolling7dTss = [];
      let running = 0;

      for (let i = 0; i < dates.length; i += 1) {
        const dTss = dailyTssMap.get(dates[i]) || 0;
        running += dTss;
        dailyTss.push(Math.round(dTss * 10) / 10);
        cumulativeTss.push(Math.round(running * 10) / 10);

        let sum7 = 0;
        const startIdx = Math.max(0, i - 6);
        for (let k = startIdx; k <= i; k += 1) {
          sum7 += dailyTss[k];
        }
        rolling7dTss.push(Math.round(sum7 * 10) / 10);
      }

      return {
        playerId: player.id,
        name: player.name,
        capNumber: player.capNumber || '1',
        color: player.color || '#0EA5E9',
        totalTss: Math.round(totalTss),
        totalHours: Math.round(totalHours * 10) / 10,
        totalDistance: Math.round(totalDistance * 10) / 10,
        totalSessions,
        dailyTss,
        cumulativeTss,
        rolling7dTss,
      };
    })
    .sort((a, b) => b.totalTss - a.totalTss || b.totalHours - a.totalHours || a.name.localeCompare(b.name, 'cs'));

  const trainingBuddies = computeTrainingBuddies(players, oldest, newest, layer);
  const formStatus = computeFormStatus(players, newest);
  const heatmap = computeConsistencyHeatmap(players, newest, layer, period);

  return {
    tssCurves: {
      dates,
      series,
    },
    formStatus,
    heatmap,
    trainingBuddies,
  };
}


