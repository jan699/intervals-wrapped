import test from 'node:test';
import assert from 'node:assert/strict';

import { parseIntervalsCsv } from '../src/parsers/csv.js';
import { computeWrapped, computeTeamWrapped } from '../src/analytics/wrapped.js';
import { generateDemoDataset, generateTeamDemoDataset } from '../src/data/demo.js';

test('parseIntervalsCsv parses standard Intervals.icu snake_case export', () => {
  const csv = [
    'id,start_date_local,type,name,moving_time,distance,total_elevation_gain,icu_training_load,average_heartrate,icu_weighted_avg_watts,icu_ftp,calories,icu_ctl,icu_atl',
    'i1,2026-05-10T07:30:00,Ride,"Ranní švih, Křivoklát",7200,62500,980,145,148,235,280,1650,64.5,72.1',
    'i2,2026-05-11T17:15:00,Run,Tempo 10km,2700,10000,110,68,162,,,690,64.8,71.4',
  ].join('\n');

  const { activities, wellness } = parseIntervalsCsv(csv);
  assert.equal(activities.length, 2);
  assert.equal(activities[0].name, 'Ranní švih, Křivoklát');
  assert.equal(activities[0].moving_time, 7200);
  assert.equal(activities[0].distance, 62500);
  assert.equal(activities[0].icu_training_load, 145);
  assert.equal(wellness.length, 2);
  assert.equal(wellness[0].ctl, 64.5);
});

test('parseIntervalsCsv parses human-readable table export with HH:MM:SS and km units', () => {
  const csv = [
    'Date;Type;Name;Moving Time;Distance;Elevation;Load',
    '2026-06-01 08:00:00;TrailRun;Ještědský okruh;1:30:00;15.5 km;620 m;98',
    '2026-06-02 07:00:00;Swim;Bazén;45:00;2.2 km;0;44',
  ].join('\n');

  const { activities } = parseIntervalsCsv(csv);
  assert.equal(activities.length, 2);
  assert.equal(activities[0].moving_time, 5400);
  assert.equal(activities[0].distance, 15500);
  assert.equal(activities[0].total_elevation_gain, 620);
  assert.equal(activities[1].moving_time, 2700);
  assert.equal(activities[1].distance, 2200);
});

test('computeWrapped calculates accurate canoe polo totals, water stats, sports, CTL, and archetype on demo data', () => {
  const demo = generateDemoDataset(new Date('2026-12-08T12:00:00Z'));
  const wrapped = computeWrapped(demo.activities, demo.wellness, {
    period: 'last365',
    athleteName: demo.athleteName,
    referenceDate: new Date('2026-12-08T12:00:00Z'),
  });

  assert.equal(wrapped.athleteName, 'Honza K.');
  assert.equal(wrapped.isWaterFocused, true);
  assert.ok(wrapped.totals.activities > 150, 'should have >150 demo activities');
  assert.ok(wrapped.totals.hours > 200, 'should have >200 total hours');
  assert.ok(wrapped.water.hours > 80, 'should have >80 hours on water');
  assert.ok(wrapped.water.sessions > 60, 'should have >60 kayak/canoe polo sessions');
  assert.equal(wrapped.sports[0].key, 'Kayaking', 'top sport should be Kayaking');
  assert.ok(wrapped.sports.some((s) => s.key === 'RockClimbing'), 'should include climbing/bouldering');
  assert.ok(wrapped.sports.some((s) => s.key === 'Yoga'), 'should include yoga');
  assert.ok(wrapped.sports.some((s) => s.key === 'WeightTraining'), 'should include strength');
  assert.equal(wrapped.months.length, 12, 'should have 12 months');
  assert.ok(wrapped.fitness.peakCtl > 35, 'should compute realistic peak CTL');
  assert.ok(wrapped.records.longestWater, 'should identify longest water session');
  assert.ok(wrapped.equivalents.poloMatches > 200, 'should compute canoe polo match equivalents');
  assert.ok(wrapped.archetype.title.length > 0, 'should assign Czech canoe polo archetype');
});

test('computeTeamWrapped aggregates team members, leaderboard, awards, and record attribution', () => {
  const ref = new Date('2026-12-08T12:00:00Z');
  const teamDemo = generateTeamDemoDataset(ref);
  const wrapped = computeTeamWrapped(teamDemo.members, {
    period: 'last365',
    teamName: teamDemo.teamName,
    referenceDate: ref,
    totalRosterCount: teamDemo.totalRosterCount,
  });

  assert.equal(wrapped.isTeam, true);
  assert.equal(wrapped.athleteName, 'Kanoepolo Praha');
  assert.equal(wrapped.team.memberCount, 6);
  assert.equal(wrapped.team.leaderboard.length, 6);
  assert.ok(
    wrapped.team.leaderboard[0].hours >= wrapped.team.leaderboard[1].hours,
    'leaderboard should be sorted descending by hours'
  );
  assert.ok(wrapped.team.awards.topHours?.name, 'should identify top hours teammate');
  assert.ok(wrapped.team.awards.topWater?.name, 'should identify top water teammate');
  assert.ok(wrapped.records.longestTime?.athleteName, 'team records should attribute athlete name');
  assert.ok(wrapped.totals.hours > 800, 'team total hours should aggregate across 6 players');
});
