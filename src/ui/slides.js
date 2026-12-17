/**
 * Story slide templates for Intervals Wrapped.
 * Each slide has its own editorial color world, bespoke SVG visualization, and Czech copy.
 */

import { fmtInt, fmtDec1, fmtDuration, fmtDateCz, escapeHtml } from './format.js';
import { POSTER_THEMES } from './poster.js';

function buildCtlSvg(ctlSeries) {
  if (!ctlSeries || ctlSeries.length < 2) {
    return '<div class="empty-chart">Nedostatek dat pro křivku kondice (CTL).</div>';
  }

  // Find global peak index so downsampling never skips the true peak
  let globalPeakIdx = 0;
  for (let i = 1; i < ctlSeries.length; i++) {
    if (ctlSeries[i].ctl > ctlSeries[globalPeakIdx].ctl) globalPeakIdx = i;
  }

  // Downsample to ~60 points while preserving start, end, and exact peak
  const step = Math.max(1, Math.floor(ctlSeries.length / 60));
  const pickedIdx = new Set([0, globalPeakIdx, ctlSeries.length - 1]);
  for (let i = 0; i < ctlSeries.length; i += step) {
    pickedIdx.add(i);
  }
  const pts = Array.from(pickedIdx)
    .sort((a, b) => a - b)
    .map((idx) => ctlSeries[idx]);

  const W = 340;
  const H = 136;
  const padX = 6;
  const padTop = 18;
  const padBot = 12;

  const vals = pts.map((p) => p.ctl);
  const minVal = Math.min(...vals) * 0.85;
  const maxVal = Math.max(...vals, 1) * 1.08;
  const range = Math.max(1, maxVal - minVal);

  let peakIdx = 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].ctl > pts[peakIdx].ctl) peakIdx = i;
  }

  const coords = pts.map((p, i) => {
    const x = padX + (i / (pts.length - 1)) * (W - padX * 2);
    const y = padTop + (1 - (p.ctl - minVal) / range) * (H - padTop - padBot);
    return { x, y, ctl: p.ctl, date: p.date };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${H - padBot} L${coords[0].x.toFixed(1)},${H - padBot} Z`;

  const peak = coords[peakIdx];
  const labelAnchor = peak.x > W * 0.72 ? 'end' : peak.x < W * 0.28 ? 'start' : 'middle';

  return `
    <svg class="ctl-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Vývoj kondice CTL během roku">
      <defs>
        <linearGradient id="ctlAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#F5A623" stop-opacity="0.38" />
          <stop offset="100%" stop-color="#F5A623" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <path class="ctl-area" d="${areaPath}" fill="url(#ctlAreaGrad)" />
      <path class="ctl-line" d="${linePath}" fill="none" stroke="#F5A623" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="${peak.x.toFixed(1)}" cy="${peak.y.toFixed(1)}" r="4.5" fill="#F0F4F7" stroke="#F5A623" stroke-width="2.5" />
      <text x="${peak.x.toFixed(1)}" y="${Math.max(13, peak.y - 9).toFixed(1)}" text-anchor="${labelAnchor}" class="ctl-peak-label">Peak ${Math.round(peak.ctl)}</text>
    </svg>
  `;
}

export function getSlides(wrapped, state = {}) {
  const posterThemeKey = state.posterTheme || 'carbon';
  const posterTheme = POSTER_THEMES[posterThemeKey] || POSTER_THEMES.carbon;
  const topSport = wrapped.sports[0];
  const isTeam = Boolean(wrapped.isTeam && wrapped.team);

  return [
    {
      id: 'intro',
      title: 'Úvod',
      themeClass: 'slide--carbon',
      render: () => `
        <div class="slide-body slide-body--intro">
          <div class="slide-eyebrow anim-up" style="--d: 0ms">${isTeam ? 'TÝMOVÝ WRAPPED' : 'INTERVALS WRAPPED'} • ${escapeHtml(wrapped.periodShort.toUpperCase())}</div>
          <h2 class="slide-headline slide-headline--xl anim-up" style="--d: 90ms">
            ${escapeHtml(wrapped.athleteName)},<br />${isTeam ? 'takhle makal<br />celý váš tým.' : 'takhle chutnal<br />tvůj rok v pohybu.'}
          </h2>
          <p class="slide-lead anim-up" style="--d: 180ms">
            ${
              isTeam
                ? `Od ${fmtDateCz(wrapped.dateRange.first)} do ${fmtDateCz(wrapped.dateRange.last)} spojilo síly <strong>${wrapped.team.memberCount} členů</strong> týmu.`
                : `Od ${fmtDateCz(wrapped.dateRange.first)} do ${fmtDateCz(wrapped.dateRange.last)} jsi nenechal tělo zahálet.`
            }
          </p>

          <div class="intro-stat-strip anim-up" style="--d: 260ms">
            <div class="intro-stat">
              <span class="mono-num intro-stat__val">${fmtInt(wrapped.totals.activities)}</span>
              <span class="intro-stat__lbl">${isTeam ? 'týmových aktivit' : 'dokončených aktivit'}</span>
            </div>
            <div class="intro-stat">
              <span class="mono-num intro-stat__val">${isTeam ? wrapped.team.memberCount : fmtInt(wrapped.totals.activeDays)}</span>
              <span class="intro-stat__lbl">${isTeam ? 'aktivních členů týmu' : `aktivních dnů (${wrapped.totals.activeDayPct} %)`}</span>
            </div>
          </div>

          <div class="slide-footer-hint anim-up" style="--d: 340ms">
            Klepni vpravo nebo stiskni šipku →
          </div>
        </div>
      `,
    },
    {
      id: 'volume',
      title: 'Celkový objem',
      themeClass: 'slide--lime',
      render: () => `
        <div class="slide-body">
          <div class="slide-eyebrow anim-up" style="--d: 0ms">01 / ${isTeam ? 'TÝMOVÝ OBJEM' : 'CELKOVÝ OBJEM'}</div>
          <div class="hero-metric anim-up" style="--d: 80ms">
            <span class="hero-metric__number mono-num">${fmtInt(wrapped.totals.hours)}</span>
            <span class="hero-metric__unit">hodin</span>
          </div>
          <p class="slide-lead anim-up" style="--d: 160ms">
            ${
              isTeam
                ? `Dohromady <strong>${fmtDec1(wrapped.equivalents.fullDaysMoving)} celých dnů</strong> pohybu — průměrně <strong>${fmtDec1(wrapped.team.avgHoursPerMember)} h</strong> na člena.`
                : `To je <strong>${fmtDec1(wrapped.equivalents.fullDaysMoving)} celých dnů</strong> čistého pohybu a průměrně <strong>${fmtDec1(wrapped.totals.avgWeeklyHours)} h</strong> týdně.`
            }
          </p>

          <div class="metric-duo anim-up" style="--d: 240ms">
            ${
              wrapped.isWaterFocused || (wrapped.water?.sessions > 0 && wrapped.totals.elevationM < 5000)
                ? `
            <div class="metric-tile">
              <div class="metric-tile__label">NA VODĚ (KAJAK)</div>
              <div class="metric-tile__val mono-num">${fmtInt(wrapped.water.hours)} h</div>
              <div class="metric-tile__sub">${wrapped.water.sessions} tréninků · ${wrapped.water.sharePct} % roku</div>
            </div>
            <div class="metric-tile">
              <div class="metric-tile__label">VZDÁLENOST</div>
              <div class="metric-tile__val mono-num">${fmtInt(wrapped.totals.distanceKm)} km</div>
              <div class="metric-tile__sub">${
                wrapped.water.distanceKm >= 20
                  ? `z toho ${fmtInt(wrapped.water.distanceKm)} km na vodě`
                  : `≈ ${fmtDec1(wrapped.equivalents.marathons)} maratonů`
              }</div>
            </div>
            `
                : `
            <div class="metric-tile">
              <div class="metric-tile__label">VZDÁLENOST</div>
              <div class="metric-tile__val mono-num">${fmtInt(wrapped.totals.distanceKm)} km</div>
              <div class="metric-tile__sub">≈ ${fmtDec1(wrapped.equivalents.marathons)} maratonů</div>
            </div>
            <div class="metric-tile">
              <div class="metric-tile__label">NASTOUPÁNO</div>
              <div class="metric-tile__val mono-num">${fmtInt(wrapped.totals.elevationM)} m</div>
              <div class="metric-tile__sub">≈ ${fmtDec1(wrapped.equivalents.snezkaCount)}× na Sněžku</div>
            </div>
            `
            }
          </div>

          ${
            wrapped.totals.calories > 0
              ? `<div class="inline-note anim-up" style="--d: 320ms">Spáleno celkem <strong>${fmtInt(wrapped.totals.calories)} kcal</strong> energie.</div>`
              : ''
          }
        </div>
      `,
    },
    {
      id: 'sports',
      title: 'Disciplíny',
      themeClass: 'slide--pine',
      render: () => {
        const list = wrapped.sports.slice(0, 5);
        const maxH = list[0]?.hours || 1;
        return `
          <div class="slide-body">
            <div class="slide-eyebrow anim-up" style="--d: 0ms">02 / ${isTeam ? 'TÝMOVÉ DISCIPLÍNY' : 'TVOJE DISCIPLÍNY'}</div>
            <h2 class="slide-headline anim-up" style="--d: 80ms">
              Královnou roku byla<br />${escapeHtml(topSport ? topSport.label : 'aktivita')}.
            </h2>
            <p class="slide-lead anim-up" style="--d: 150ms">
              ${isTeam ? 'Celý tým dohromady prostřídal' : 'Celkem jsi prostřídal'} <strong>${wrapped.sports.length}</strong> ${wrapped.sports.length === 1 ? 'disciplínu' : wrapped.sports.length < 5 ? 'disciplíny' : 'disciplín'}.
            </p>

            <div class="sport-bars anim-up" style="--d: 220ms">
              ${list
                .map(
                  (sp, idx) => `
                <div class="sport-row" style="--bar-delay: ${240 + idx * 70}ms">
                  <div class="sport-row__top">
                    <span class="sport-row__name">${escapeHtml(sp.label)}</span>
                    <span class="sport-row__meta mono-num">${fmtDec1(sp.hours)} h · ${sp.count}× · ${sp.sharePct} %</span>
                  </div>
                  <div class="sport-bar-track">
                    <div class="sport-bar-fill" style="--w: ${Math.max(5, Math.round((sp.hours / maxH) * 100))}%; background: ${idx === 0 ? '#FF4D24' : sp.color}"></div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `;
      },
    },
    {
      id: 'rhythm',
      title: 'Měsíční rytmus',
      themeClass: 'slide--paper',
      render: () => {
        const maxM = Math.max(...wrapped.months.map((m) => m.hours), 1);
        const maxDow = Math.max(...wrapped.dowStats.map((d) => d.hours), 1);
        return `
          <div class="slide-body">
            <div class="slide-eyebrow anim-up" style="--d: 0ms">03 / RYTMUS & KONZISTENCE</div>
            <h2 class="slide-headline anim-up" style="--d: 80ms">
              Nejsilnější měsíc?<br />${escapeHtml(wrapped.peakMonth ? wrapped.peakMonth.full : '—')}.
            </h2>
            <p class="slide-lead anim-up" style="--d: 140ms">
              Právě <strong>${escapeHtml(wrapped.peakMonth ? wrapped.peakMonth.inPhrase : '—')}</strong> ${isTeam ? 'tým společně odtrénoval' : 'jsi odtrénoval'} <strong>${fmtDec1(wrapped.peakMonth?.hours || 0)} h</strong> (${wrapped.peakMonth?.count || 0} aktivit).
            </p>

            <div class="month-chart anim-up" style="--d: 200ms" role="img" aria-label="Měsíční objem hodin">
              ${wrapped.months
                .map((m) => {
                  const pct = Math.max(8, Math.round((m.hours / maxM) * 100));
                  const isPeak = wrapped.peakMonth && m.ym === wrapped.peakMonth.ym;
                  return `
                    <div class="month-col ${isPeak ? 'is-peak' : ''}">
                      <div class="month-col__bar-wrap">
                        <div class="month-col__bar" style="--h: ${pct}%"></div>
                      </div>
                      <span class="month-col__lbl mono-num">${escapeHtml(m.short)}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>

            <div class="rhythm-footer anim-up" style="--d: 280ms">
              <div class="dow-strip">
                ${wrapped.dowStats
                  .map((d) => {
                    const opacity = (0.2 + 0.8 * (d.hours / maxDow)).toFixed(2);
                    const isFav = wrapped.favoriteDay && d.index === wrapped.favoriteDay.index;
                    return `<div class="dow-cell ${isFav ? 'is-fav' : ''}" style="--op: ${opacity}">${d.short}</div>`;
                  })
                  .join('')}
              </div>
              <div class="rhythm-facts">
                <span>Nejvíc času <strong>${escapeHtml(wrapped.favoriteDay.inPhrase)}</strong></span>
                <span>Nejčastěji: <strong>${escapeHtml(wrapped.favoriteTimeOfDay.label)}</strong></span>
                <span>${isTeam ? `Celková týmová zátěž: <strong>${fmtInt(wrapped.totals.load)} TSS</strong>` : `Nejdelší série: <strong>${wrapped.streaks.daily.length} dnů</strong> (${wrapped.streaks.weekly} týdnů v řadě)`}</span>
              </div>
            </div>
          </div>
        `;
      },
    },
    isTeam
      ? {
          id: 'team-leaderboard',
          title: 'Týmový žebříček',
          themeClass: 'slide--petrol',
          render: () => {
            const top5 = wrapped.team.leaderboard.slice(0, 5);
            const maxH = top5[0]?.hours || 1;
            const { awards } = wrapped.team;
            const awardCards = [
              awards.topWater && {
                label: 'KRÁL VODY',
                name: awards.topWater.name,
                val: `${fmtDec1(awards.topWater.waterHours)} h`,
              },
              awards.topDays && {
                label: 'NEJVÍC DNŮ',
                name: awards.topDays.name,
                val: `${awards.topDays.activeDays} dnů`,
              },
              awards.topLoad && {
                label: 'NEJVYŠŠÍ ZÁTĚŽ',
                name: awards.topLoad.name,
                val: `${fmtInt(awards.topLoad.load)} TSS`,
              },
            ].filter(Boolean);

            return `
              <div class="slide-body">
                <div class="slide-eyebrow anim-up" style="--d: 0ms">04 / TÝMOVÝ ŽEBŘÍČEK</div>
                <h2 class="slide-headline anim-up" style="--d: 80ms">
                  Tahoun roku:<br />${escapeHtml(awards.topHours?.name || '—')}.
                </h2>
                <p class="slide-lead anim-up" style="--d: 140ms">
                  TOP ${top5.length} z ${wrapped.team.memberCount} aktivních členů podle celkového času v pohybu.
                </p>

                <div class="sport-bars anim-up" style="--d: 200ms">
                  ${top5
                    .map(
                      (m, idx) => `
                    <div class="sport-row" style="--bar-delay: ${220 + idx * 65}ms">
                      <div class="sport-row__top">
                        <span class="sport-row__name"><span class="rank-num mono-num">#${idx + 1}</span> ${escapeHtml(m.name)}</span>
                        <span class="sport-row__meta mono-num">${fmtDec1(m.hours)} h · ${m.activities}×</span>
                      </div>
                      <div class="sport-bar-track">
                        <div class="sport-bar-fill" style="--w: ${Math.max(8, Math.round((m.hours / maxH) * 100))}%; background: ${idx === 0 ? '#F5A623' : '#38BDF8'}"></div>
                      </div>
                    </div>
                  `
                    )
                    .join('')}
                </div>

                ${
                  awardCards.length > 0
                    ? `<div class="perf-strip team-awards-strip anim-up" style="--d: 340ms">
                        ${awardCards
                          .slice(0, 3)
                          .map(
                            (a) => `
                          <div class="perf-chip">
                            <span class="perf-chip__lbl">${a.label}</span>
                            <span class="perf-chip__name">${escapeHtml(a.name)}</span>
                            <span class="perf-chip__val mono-num">${a.val}</span>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                    : ''
                }
              </div>
            `;
          },
        }
      : {
          id: 'fitness',
          title: 'Kondice & Zátěž',
          themeClass: 'slide--petrol',
          render: () => {
            const { fitness, totals } = wrapped;
            const deltaSign = fitness.ctlDelta > 0 ? '+' : '';
            const perfItems = [];
            if (fitness.maxFtp > 0) perfItems.push({ label: 'MAX FTP', value: `${fitness.maxFtp} W` });
            if (fitness.maxNp > 0) perfItems.push({ label: 'MAX NP', value: `${fitness.maxNp} W` });
            if (fitness.avgHr > 0) perfItems.push({ label: 'PRŮM. TEP', value: `${fitness.avgHr} bpm` });
            if (fitness.maxHr > 0) perfItems.push({ label: 'MAX TEP', value: `${fitness.maxHr} bpm` });

            return `
              <div class="slide-body">
                <div class="slide-eyebrow anim-up" style="--d: 0ms">04 / KONDICE & ZÁTĚŽ</div>
                <h2 class="slide-headline anim-up" style="--d: 80ms">
                  Vrchol formy:<br />Fitness ${fitness.peakCtl} CTL.
                </h2>
                <p class="slide-lead anim-up" style="--d: 140ms">
                  Celková zátěž <strong>${fmtInt(totals.load)} TSS</strong>${fitness.peakCtlDate ? `, vrchol ${fmtDateCz(fitness.peakCtlDate)}` : ''} (změna CTL: <strong>${deltaSign}${fitness.ctlDelta}</strong>).
                </p>

                <div class="ctl-card anim-up" style="--d: 210ms">
                  ${buildCtlSvg(fitness.ctlSeries)}
                </div>

                <div class="intensity-block anim-up" style="--d: 280ms">
                  <div class="intensity-block__title">ROZLOŽENÍ INTENZITY TRÉNINKŮ</div>
                  <div class="intensity-bar">
                    <div class="intensity-seg intensity-seg--easy" style="width: ${fitness.intensityPct.easy}%"></div>
                    <div class="intensity-seg intensity-seg--mod" style="width: ${fitness.intensityPct.moderate}%"></div>
                    <div class="intensity-seg intensity-seg--hard" style="width: ${fitness.intensityPct.hard}%"></div>
                  </div>
                  <div class="intensity-legend mono-num">
                    <span>Lehké ${fitness.intensityPct.easy} %</span>
                    <span>Střední ${fitness.intensityPct.moderate} %</span>
                    <span>Náročné ${fitness.intensityPct.hard} %</span>
                  </div>
                </div>

                ${
                  perfItems.length > 0
                    ? `<div class="perf-strip anim-up" style="--d: 340ms">
                        ${perfItems
                          .slice(0, 3)
                          .map(
                            (item) => `
                          <div class="perf-chip">
                            <span class="perf-chip__lbl">${item.label}</span>
                            <span class="perf-chip__val mono-num">${item.value}</span>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                    : ''
                }
              </div>
            `;
          },
        },
    {
      id: 'records',
      title: 'Největší výkony',
      themeClass: 'slide--terracotta',
      render: () => {
        const { records } = wrapped;
        const showWaterRecord =
          records.longestWater &&
          (wrapped.isWaterFocused || !records.highestElevation || records.highestElevation.elevationM < 300);

        const recMeta = (rec) =>
          `${rec.athleteName ? `${rec.athleteName} · ` : ''}${rec.sport} · ${fmtDateCz(rec.date)}`;

        const rows = [
          records.longestTime && {
            tag: 'NEJDELŠÍ TRÉNINK',
            metric: fmtDuration(records.longestTime.movingSec),
            name: records.longestTime.name,
            meta: recMeta(records.longestTime),
          },
          showWaterRecord &&
            records.longestWater.name !== records.longestTime?.name && {
              tag: 'NEJDELŠÍ NA VODĚ',
              metric: fmtDuration(records.longestWater.movingSec),
              name: records.longestWater.name,
              meta: recMeta(records.longestWater),
            },
          records.longestDistance && {
            tag: 'NEJDELŠÍ TRASA',
            metric: `${fmtDec1(records.longestDistance.distanceKm)} km`,
            name: records.longestDistance.name,
            meta: recMeta(records.longestDistance),
          },
          !showWaterRecord &&
            records.highestElevation && {
              tag: 'NEJVĚTŠÍ PŘEVÝŠENÍ',
              metric: `${fmtInt(records.highestElevation.elevationM)} m`,
              name: records.highestElevation.name,
              meta: recMeta(records.highestElevation),
            },
          records.hardestLoad && {
            tag: 'NEJTĚŽŠÍ TRÉNINK',
            metric: `${fmtInt(records.hardestLoad.load)} TSS`,
            name: records.hardestLoad.name,
            meta: recMeta(records.hardestLoad),
          },
        ]
          .filter(Boolean)
          .slice(0, 4);

        return `
          <div class="slide-body">
            <div class="slide-eyebrow anim-up" style="--d: 0ms">05 / ${isTeam ? 'TÝMOVÉ REKORDY' : 'NEJVĚTŠÍ VÝKONY'}</div>
            <h2 class="slide-headline anim-up" style="--d: 80ms">
              ${isTeam ? 'Dny, kdy tým<br />posunul hranice.' : 'Dny, kdy jsi<br />posunul hranice.'}
            </h2>

            <div class="records-list">
              ${rows
                .map(
                  (r, i) => `
                <div class="record-row anim-up" style="--d: ${160 + i * 75}ms">
                  <div class="record-row__head">
                    <span class="record-row__tag">${r.tag}</span>
                    <span class="record-row__metric mono-num">${escapeHtml(r.metric)}</span>
                  </div>
                  <div class="record-row__name">${escapeHtml(r.name)}</div>
                  <div class="record-row__meta">${escapeHtml(r.meta)}</div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `;
      },
    },
    {
      id: 'archetype',
      title: isTeam ? 'Týmový archetyp' : 'Tvoje osobnost',
      themeClass: 'slide--gold',
      render: () => `
        <div class="slide-body slide-body--archetype">
          <div class="slide-eyebrow anim-up" style="--d: 0ms">06 / ${isTeam ? 'TÝMOVÝ ARCHETYP' : 'SPORTOVNÍ ARCHETYP'}</div>
          <h2 class="slide-headline slide-headline--xl anim-up" style="--d: 90ms">
            ${escapeHtml(wrapped.archetype.title)}
          </h2>
          <p class="archetype-sub anim-up" style="--d: 160ms">
            „${escapeHtml(wrapped.archetype.subtitle)}“
          </p>
          <p class="slide-lead anim-up" style="--d: 230ms">
            ${escapeHtml(wrapped.archetype.description)}
          </p>

          <div class="trait-row anim-up" style="--d: 300ms">
            ${wrapped.archetype.traits
              .map((t) => `<span class="trait-tag">${escapeHtml(t)}</span>`)
              .join('')}
          </div>

          <div class="equiv-box anim-up" style="--d: 370ms">
            ${
              wrapped.isWaterFocused || wrapped.water?.sessions > 0
                ? `
            <div class="equiv-item">
              <span class="mono-num equiv-item__val">${fmtInt(wrapped.equivalents.poloMatches)}×</span>
              <span class="equiv-item__lbl">zápas kanoepola</span>
            </div>
            <div class="equiv-item">
              <span class="mono-num equiv-item__val">${fmtDec1(wrapped.equivalents.vltavaTrips)}×</span>
              <span class="equiv-item__lbl">délka Vltavy</span>
            </div>
            <div class="equiv-item">
              <span class="mono-num equiv-item__val">${fmtDec1(wrapped.equivalents.fullDaysMoving)}</span>
              <span class="equiv-item__lbl">dnů nonstop</span>
            </div>
            `
                : `
            <div class="equiv-item">
              <span class="mono-num equiv-item__val">${fmtDec1(wrapped.equivalents.everestCount)}×</span>
              <span class="equiv-item__lbl">Mount Everest</span>
            </div>
            <div class="equiv-item">
              <span class="mono-num equiv-item__val">${fmtDec1(wrapped.equivalents.pragueToBrno)}×</span>
              <span class="equiv-item__lbl">Praha → Brno</span>
            </div>
            <div class="equiv-item">
              <span class="mono-num equiv-item__val">${fmtDec1(wrapped.equivalents.fullDaysMoving)}</span>
              <span class="equiv-item__lbl">dnů nonstop</span>
            </div>
            `
            }
          </div>
        </div>
      `,
    },
    {
      id: 'summary',
      title: 'Souhrnná karta',
      themeClass: 'slide--carbon',
      render: () => {
        const showWaterMetric =
          wrapped.isWaterFocused || (wrapped.water?.sessions > 0 && wrapped.totals.elevationM < 5000);
        return `
        <div class="slide-body slide-body--summary">
          <div class="slide-eyebrow anim-up" style="--d: 0ms">07 / ${isTeam ? 'SDÍLEJ TÝMOVÝ ROK' : 'SDÍLEJ SVŮJ ROK'}</div>

          <div class="poster-preview anim-up" style="--d: 80ms; --p-bg: ${posterTheme.bg}; --p-surface: ${posterTheme.surface}; --p-fg: ${posterTheme.fg}; --p-muted: ${posterTheme.muted}; --p-accent: ${posterTheme.accent}; --p-div: ${posterTheme.divider}">
            <div class="poster-preview__top mono-num">
              <span>${isTeam ? 'TÝMOVÝ WRAPPED' : 'INTERVALS WRAPPED'}</span>
              <span>${escapeHtml(wrapped.periodShort.toUpperCase())}</span>
            </div>
            <div class="poster-preview__title">${escapeHtml(wrapped.archetype.title)}</div>
            <div class="poster-preview__name">${escapeHtml(wrapped.athleteName)}${isTeam ? ` · ${wrapped.team.memberCount} členů` : ''}</div>

            <div class="poster-preview__grid">
              <div class="poster-mini">
                <span>ČAS CELKEM</span>
                <strong class="mono-num">${fmtInt(wrapped.totals.hours)} h</strong>
              </div>
              <div class="poster-mini">
                <span>${showWaterMetric ? 'NA VODĚ' : 'PŘEVÝŠENÍ'}</span>
                <strong class="mono-num">${showWaterMetric ? `${fmtInt(wrapped.water.hours)} h` : `${fmtInt(wrapped.totals.elevationM)} m`}</strong>
              </div>
              <div class="poster-mini">
                <span>VZDÁLENOST</span>
                <strong class="mono-num">${fmtInt(wrapped.totals.distanceKm)} km</strong>
              </div>
              <div class="poster-mini">
                <span>${isTeam ? 'TAHOUN TÝMU' : 'PEAK CTL'}</span>
                <strong class="mono-num">${isTeam ? escapeHtml(wrapped.team.awards.topHours?.name || '—') : wrapped.fitness.peakCtl}</strong>
              </div>
            </div>

            <div class="poster-preview__sports">
              ${wrapped.sports
                .slice(0, 3)
                .map(
                  (s) =>
                    `<span>${escapeHtml(s.label)} <strong>${s.sharePct}%</strong></span>`
                )
                .join('')}
            </div>
          </div>

          <div class="poster-controls anim-up" style="--d: 160ms">
            <div class="theme-switcher" role="group" aria-label="Motiv exportované karty">
              ${Object.values(POSTER_THEMES)
                .map(
                  (t) => `
                <button type="button" class="theme-btn ${t.id === posterThemeKey ? 'is-active' : ''}" data-poster-theme="${t.id}">
                  <span class="theme-dot" style="background: ${t.bg}; border-color: ${t.accent}"></span>
                  ${escapeHtml(t.label)}
                </button>
              `
                )
                .join('')}
            </div>

            <button type="button" id="btn-download-png" class="btn btn--primary btn--full">
              Stáhnout souhrnnou kartu (PNG)
            </button>

            <div class="summary-secondary-actions">
              <button type="button" id="btn-replay-story" class="btn btn--ghost">Přehrát znovu</button>
              <button type="button" id="btn-change-source" class="btn btn--ghost">Změnit data</button>
            </div>
          </div>
        </div>
      `;
      },
    },
  ];
}
