import { escapeHtml, formatShortDate, formatFullDate } from './format.js';

const SPORT_SHORT = {
  water: { label: 'Voda', color: '#0284C7' },
  cycling: { label: 'Kolo', color: '#EA580C' },
  strength: { label: 'Síla', color: '#B45309' },
  running: { label: 'Běh', color: '#C83E2B' },
  nordic: { label: 'Běžky', color: '#0891B2' },
  other: { label: 'Ostatní', color: '#64748B' },
};

const PIE_METRICS = {
  totalTss: {
    label: 'Zátěž (TSS)',
    short: 'TSS',
    format: (v) => `${Math.round(v)} TSS`,
  },
  totalHours: {
    label: 'Čas (h)',
    short: 'h',
    format: (v) => `${(Math.round(v * 10) / 10).toFixed(1)} h`,
  },
  totalDistance: {
    label: 'Vzdálenost (km)',
    short: 'km',
    format: (v) => `${(Math.round(v * 10) / 10).toFixed(1)} km`,
  },
  totalSessions: {
    label: 'Tréninky',
    short: 'tréninků',
    format: (v) => `${Math.round(v)}×`,
  },
};

function formatDurationMin(mins) {
  const m = Math.max(1, Math.round(Number(mins) || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} min`;
  return rem === 0 ? `${h} h` : `${h} h ${rem} min`;
}

function niceMaxTick(rawMax) {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 100;
  const exp = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const frac = rawMax / exp;
  let niceFrac = 10;
  if (frac <= 1.2) niceFrac = 1.2;
  else if (frac <= 1.5) niceFrac = 1.5;
  else if (frac <= 2) niceFrac = 2;
  else if (frac <= 2.5) niceFrac = 2.5;
  else if (frac <= 3) niceFrac = 3;
  else if (frac <= 4) niceFrac = 4;
  else if (frac <= 5) niceFrac = 5;
  else if (frac <= 6) niceFrac = 6;
  else if (frac <= 8) niceFrac = 8;
  return Math.ceil(niceFrac * exp);
}

function polarToCartesian(cx, cy, r, angleRad) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function describeDonutSlice(cx, cy, outerR, innerR, startAngle, endAngle) {
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  const oStart = polarToCartesian(cx, cy, outerR, startAngle);
  const oEnd = polarToCartesian(cx, cy, outerR, endAngle);
  const iEnd = polarToCartesian(cx, cy, innerR, endAngle);
  const iStart = polarToCartesian(cx, cy, innerR, startAngle);
  return [
    `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `L ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export class StatsView {
  constructor(elements, { onSelectPlayer, getDevicePlayer } = {}) {
    this.els = elements;
    this.onSelectPlayer = onSelectPlayer || (() => {});
    this.getDevicePlayer = getDevicePlayer || (() => null);

    this.snapshot = null;
    this.pieMetric = 'totalTss';
    this.curveMode = 'cumulativeTss';
    this.hiddenSeriesIds = new Set();
    this.hoveredPieId = null;
    this.hoveredCurvePlayerId = null;
    this.buddyFilterPlayerId = 'all';

    this.bindControls();
  }

  bindControls() {
    if (this.els.statsPieMetricSelect) {
      this.els.statsPieMetricSelect.addEventListener('change', () => {
        this.pieMetric = this.els.statsPieMetricSelect.value || 'totalTss';
        this.hoveredPieId = null;
        this.renderPieChart();
      });
    }

    if (this.els.statsCurveModeBtns) {
      this.els.statsCurveModeBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.curveMode = btn.dataset.curveMode || 'cumulativeTss';
          this.els.statsCurveModeBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
          this.renderTssCurves();
        });
      });
    }

    if (this.els.statsBuddyPlayerFilter) {
      this.els.statsBuddyPlayerFilter.addEventListener('change', () => {
        this.buddyFilterPlayerId = this.els.statsBuddyPlayerFilter.value || 'all';
        this.renderTrainingBuddies();
      });
    }
  }

  update(snapshot) {
    this.snapshot = snapshot;
    if (!snapshot) return;

    // Clean stale hidden IDs if players changed
    const currentIds = new Set((snapshot.stats?.tssCurves?.series || []).map((s) => s.playerId));
    for (const id of [...this.hiddenSeriesIds]) {
      if (!currentIds.has(id)) this.hiddenSeriesIds.delete(id);
    }
    if (this.buddyFilterPlayerId !== 'all' && !currentIds.has(this.buddyFilterPlayerId)) {
      this.buddyFilterPlayerId = 'all';
    }

    this.syncBuddyFilterOptions();
    this.renderPieChart();
    this.renderTssCurves();
    this.renderTrainingBuddies();
  }

  syncBuddyFilterOptions() {
    const sel = this.els.statsBuddyPlayerFilter;
    if (!sel || !this.snapshot) return;
    const series = this.snapshot.stats?.tssCurves?.series || [];
    const options = [
      '<option value="all">Všichni hráči</option>',
      ...series.map(
        (s) =>
          `<option value="${escapeHtml(s.playerId)}" ${
            s.playerId === this.buddyFilterPlayerId ? 'selected' : ''
          }>${escapeHtml(s.name)}</option>`
      ),
    ];
    sel.innerHTML = options.join('');
    sel.value = this.buddyFilterPlayerId;
  }

  /* ==================== 1. PIE / DONUT CHART ==================== */

  renderPieChart() {
    const wrap = this.els.statsPieContainer;
    if (!wrap || !this.snapshot) return;

    const series = this.snapshot.stats?.tssCurves?.series || [];
    const meta = PIE_METRICS[this.pieMetric] || PIE_METRICS.totalTss;
    const items = series
      .map((s) => ({
        playerId: s.playerId,
        name: s.name,
        capNumber: s.capNumber,
        color: s.color,
        value: Number(s[this.pieMetric] || 0),
      }))
      .filter((it) => it.value > 0)
      .sort((a, b) => b.value - a.value);

    const total = items.reduce((sum, it) => sum + it.value, 0);

    if (items.length === 0 || total <= 0) {
      wrap.innerHTML = `
        <div class="stats-empty">
          V tomto období a sportu zatím nejsou žádné zaznamenané hodnoty pro <strong>${escapeHtml(meta.label)}</strong>.
        </div>
      `;
      return;
    }

    const cx = 110;
    const cy = 110;
    const outerR = 96;
    const innerR = 58;

    let angle = -Math.PI / 2;
    const slices = items.map((it) => {
      const share = it.value / total;
      const sweep = share * Math.PI * 2;
      const startAngle = angle;
      const endAngle = angle + sweep;
      angle = endAngle;
      return { ...it, share, startAngle, endAngle };
    });

    const pathsHtml =
      slices.length === 1
        ? `
          <circle
            class="pie-slice is-single"
            data-player-id="${escapeHtml(slices[0].playerId)}"
            cx="${cx}"
            cy="${cy}"
            r="${(outerR + innerR) / 2}"
            fill="none"
            stroke="${escapeHtml(slices[0].color)}"
            stroke-width="${outerR - innerR}"
          />
        `
        : slices
            .map((sl) => {
              // Tiny visual gap between slices for crisp separation
              const gap = slices.length > 1 ? Math.min(0.02, (sl.endAngle - sl.startAngle) * 0.12) : 0;
              const d = describeDonutSlice(
                cx,
                cy,
                outerR,
                innerR,
                sl.startAngle + gap / 2,
                sl.endAngle - gap / 2
              );
              return `
                <path
                  class="pie-slice"
                  data-player-id="${escapeHtml(sl.playerId)}"
                  d="${d}"
                  fill="${escapeHtml(sl.color)}"
                />
              `;
            })
            .join('');

    const legendHtml = slices
      .map((sl) => {
        const pct = Math.round(sl.share * 1000) / 10;
        return `
          <button
            type="button"
            class="pie-legend-row"
            data-player-id="${escapeHtml(sl.playerId)}"
          >
            <span class="pie-legend-dot" style="background: ${escapeHtml(sl.color)}"></span>
            <span class="pie-legend-name">${escapeHtml(sl.name)}</span>
            <span class="pie-legend-val">${escapeHtml(meta.format(sl.value))}</span>
            <span class="pie-legend-pct">${pct.toFixed(1)} %</span>
          </button>
        `;
      })
      .join('');

    wrap.innerHTML = `
      <div class="pie-layout">
        <div class="pie-svg-wrap">
          <svg class="pie-svg" viewBox="0 0 220 220" role="img" aria-label="Koláčový graf podílu tréninku v týmu">
            ${pathsHtml}
          </svg>
          <div class="pie-center" id="pieCenterReadout">
            <span class="pie-center-label">Celkem tým</span>
            <strong class="pie-center-val">${escapeHtml(meta.format(total))}</strong>
            <span class="pie-center-sub">${slices.length} ${
              slices.length === 1 ? 'aktivní hráč' : slices.length <= 4 ? 'aktivní hráči' : 'aktivních hráčů'
            }</span>
          </div>
        </div>
        <div class="pie-legend">${legendHtml}</div>
      </div>
    `;

    const centerEl = wrap.querySelector('#pieCenterReadout');
    const sliceEls = wrap.querySelectorAll('.pie-slice');
    const legendEls = wrap.querySelectorAll('.pie-legend-row');

    const setHighlight = (playerId) => {
      this.hoveredPieId = playerId;
      sliceEls.forEach((el) => {
        const active = el.dataset.playerId === playerId;
        el.classList.toggle('is-active', active);
        el.classList.toggle('is-dimmed', Boolean(playerId) && !active);
      });
      legendEls.forEach((el) => {
        el.classList.toggle('is-active', el.dataset.playerId === playerId);
      });
      if (!centerEl) return;
      if (!playerId) {
        centerEl.innerHTML = `
          <span class="pie-center-label">Celkem tým</span>
          <strong class="pie-center-val">${escapeHtml(meta.format(total))}</strong>
          <span class="pie-center-sub">${slices.length} ${
            slices.length === 1 ? 'aktivní hráč' : slices.length <= 4 ? 'aktivní hráči' : 'aktivních hráčů'
          }</span>
        `;
        return;
      }
      const match = slices.find((s) => s.playerId === playerId);
      if (match) {
        const pct = (Math.round(match.share * 1000) / 10).toFixed(1);
        centerEl.innerHTML = `
          <span class="pie-center-label" style="color:${escapeHtml(match.color)}">${escapeHtml(match.name)}</span>
          <strong class="pie-center-val">${escapeHtml(meta.format(match.value))}</strong>
          <span class="pie-center-sub">${pct} % z týmu</span>
        `;
      }
    };

    sliceEls.forEach((el) => {
      el.addEventListener('mouseenter', () => setHighlight(el.dataset.playerId));
      el.addEventListener('mouseleave', () => setHighlight(null));
      el.addEventListener('click', () => this.onSelectPlayer(el.dataset.playerId));
    });

    legendEls.forEach((el) => {
      el.addEventListener('mouseenter', () => setHighlight(el.dataset.playerId));
      el.addEventListener('mouseleave', () => setHighlight(null));
      el.addEventListener('click', () => this.onSelectPlayer(el.dataset.playerId));
    });
  }

  /* ==================== 2. TSS CURVES OVER TIME ==================== */

  renderTssCurves() {
    const wrap = this.els.statsCurvesContainer;
    if (!wrap || !this.snapshot) return;

    const tssData = this.snapshot.stats?.tssCurves;
    const dates = tssData?.dates || [];
    const allSeries = tssData?.series || [];

    if (dates.length === 0 || allSeries.length === 0) {
      wrap.innerHTML = `<div class="stats-empty">Zatím nejsou k dispozici žádná data pro zobrazení křivek TSS.</div>`;
      return;
    }

    const modeKey = ['cumulativeTss', 'rolling7dTss', 'dailyTss'].includes(this.curveMode)
      ? this.curveMode
      : 'cumulativeTss';

    const visibleSeries = allSeries.filter((s) => !this.hiddenSeriesIds.has(s.playerId));

    // Find max value across visible series
    let rawMax = 0;
    for (const s of visibleSeries) {
      const vals = s[modeKey] || [];
      for (const v of vals) {
        if (v > rawMax) rawMax = v;
      }
    }
    const yMax = niceMaxTick(rawMax > 0 ? rawMax : 50);

    const W = 680;
    const H = 285;
    const padL = 48;
    const padR = 18;
    const padT = 16;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xFor = (idx) =>
      dates.length <= 1 ? padL + plotW / 2 : padL + (idx / (dates.length - 1)) * plotW;
    const yFor = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;

    // Horizontal grid lines (4 intervals)
    const gridSteps = 4;
    const gridHtml = [];
    for (let g = 0; g <= gridSteps; g += 1) {
      const frac = g / gridSteps;
      const val = Math.round(yMax * frac);
      const y = yFor(val);
      gridHtml.push(`
        <line class="chart-grid-line" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" />
        <text class="chart-axis-text" x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${val}</text>
      `);
    }

    // X-axis date labels (5–6 crisp ticks)
    const tickCount = Math.min(dates.length, 6);
    const xTicksHtml = [];
    const seenIdx = new Set();
    for (let t = 0; t < tickCount; t += 1) {
      const idx =
        tickCount === 1
          ? 0
          : Math.round((t / (tickCount - 1)) * (dates.length - 1));
      if (seenIdx.has(idx)) continue;
      seenIdx.add(idx);
      const x = xFor(idx);
      const anchor = t === 0 ? 'start' : t === tickCount - 1 ? 'end' : 'middle';
      xTicksHtml.push(`
        <text class="chart-axis-text" x="${x.toFixed(1)}" y="${H - 10}" text-anchor="${anchor}">
          ${escapeHtml(formatShortDate(dates[idx]))}
        </text>
      `);
    }

    // Series paths (draw bottom-ranked first so leader sits cleanly on top)
    const drawOrder = [...visibleSeries].reverse();
    const linesHtml = drawOrder
      .map((s) => {
        const vals = s[modeKey] || [];
        const pts = vals
          .map((v, idx) => `${xFor(idx).toFixed(1)},${yFor(v).toFixed(1)}`)
          .join(' ');
        const lastVal = vals[vals.length - 1] ?? 0;
        const lastX = xFor(vals.length - 1);
        const lastY = yFor(lastVal);
        return `
          <g class="curve-series" data-player-id="${escapeHtml(s.playerId)}">
            <polyline
              class="curve-line"
              fill="none"
              stroke="${escapeHtml(s.color)}"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              points="${pts}"
            />
            <circle
              class="curve-end-dot"
              cx="${lastX.toFixed(1)}"
              cy="${lastY.toFixed(1)}"
              r="3.5"
              fill="${escapeHtml(s.color)}"
              stroke="#ffffff"
              stroke-width="1.5"
            />
          </g>
        `;
      })
      .join('');

    // Interactive player filter chips
    const chipsHtml = allSeries
      .map((s) => {
        const hidden = this.hiddenSeriesIds.has(s.playerId);
        return `
          <button
            type="button"
            class="curve-chip ${hidden ? 'is-off' : ''}"
            data-player-id="${escapeHtml(s.playerId)}"
            aria-pressed="${String(!hidden)}"
          >
            <span class="curve-chip-dot" style="background:${escapeHtml(s.color)}"></span>
            <span>${escapeHtml(s.name)}</span>
            <strong>${Math.round(s.totalTss)}</strong>
          </button>
        `;
      })
      .join('');

    wrap.innerHTML = `
      <div class="curve-stage" id="tssCurveStage">
        <svg class="curve-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Graf vývoje TSS v čase">
          <g class="chart-grid">${gridHtml.join('')}</g>
          <g class="chart-x-axis">${xTicksHtml.join('')}</g>
          <g class="chart-lines">${linesHtml}</g>
          <line class="chart-crosshair" id="tssCrosshair" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" hidden />
          <g class="chart-hover-dots" id="tssHoverDots"></g>
          <rect
            class="chart-hit-area"
            id="tssHitArea"
            x="${padL}"
            y="${padT}"
            width="${plotW}"
            height="${plotH}"
            fill="transparent"
          />
        </svg>
        <div class="chart-tooltip" id="tssChartTooltip" hidden></div>
      </div>
      <div class="curve-chips" aria-label="Filtrovat hráče v grafu">
        ${chipsHtml}
      </div>
    `;

    // Wire chip toggling & hover focus
    const seriesEls = wrap.querySelectorAll('.curve-series');
    wrap.querySelectorAll('.curve-chip').forEach((chip) => {
      const pid = chip.dataset.playerId;
      chip.addEventListener('click', () => {
        if (this.hiddenSeriesIds.has(pid)) {
          this.hiddenSeriesIds.delete(pid);
        } else if (allSeries.length - this.hiddenSeriesIds.size > 1) {
          // Keep at least 1 visible curve
          this.hiddenSeriesIds.add(pid);
        }
        this.renderTssCurves();
      });
      chip.addEventListener('mouseenter', () => {
        if (this.hiddenSeriesIds.has(pid)) return;
        seriesEls.forEach((g) => {
          const match = g.dataset.playerId === pid;
          g.classList.toggle('is-emphasized', match);
          g.classList.toggle('is-dimmed', !match);
        });
      });
      chip.addEventListener('mouseleave', () => {
        seriesEls.forEach((g) => {
          g.classList.remove('is-emphasized', 'is-dimmed');
        });
      });
    });

    // Wire interactive crosshair & floating tooltip
    const hitArea = wrap.querySelector('#tssHitArea');
    const crosshair = wrap.querySelector('#tssCrosshair');
    const hoverDots = wrap.querySelector('#tssHoverDots');
    const tooltip = wrap.querySelector('#tssChartTooltip');
    const stage = wrap.querySelector('#tssCurveStage');

    if (hitArea && crosshair && hoverDots && tooltip && stage && visibleSeries.length > 0) {
      const handleMove = (clientX) => {
        const svgRect = hitArea.getBoundingClientRect();
        if (svgRect.width <= 0) return;
        const rel = Math.max(0, Math.min(1, (clientX - svgRect.left) / svgRect.width));
        const idx = dates.length <= 1 ? 0 : Math.round(rel * (dates.length - 1));
        const cx = xFor(idx);

        crosshair.setAttribute('x1', cx.toFixed(1));
        crosshair.setAttribute('x2', cx.toFixed(1));
        crosshair.hidden = false;

        const rows = visibleSeries
          .map((s) => ({
            name: s.name,
            color: s.color,
            val: Number((s[modeKey] || [])[idx] ?? 0),
            daily: Number((s.dailyTss || [])[idx] ?? 0),
          }))
          .sort((a, b) => b.val - a.val);

        hoverDots.innerHTML = rows
          .map(
            (r) => `
              <circle
                cx="${cx.toFixed(1)}"
                cy="${yFor(r.val).toFixed(1)}"
                r="4.2"
                fill="${escapeHtml(r.color)}"
                stroke="#ffffff"
                stroke-width="1.6"
              />
            `
          )
          .join('');

        const modeSubtitle =
          modeKey === 'cumulativeTss'
            ? 'Kumulativní TSS'
            : modeKey === 'rolling7dTss'
            ? '7denní součet TSS'
            : 'Denní TSS';

        tooltip.innerHTML = `
          <div class="chart-tooltip-date">${escapeHtml(formatFullDate(dates[idx]))} · <span>${modeSubtitle}</span></div>
          <div class="chart-tooltip-list">
            ${rows
              .slice(0, 8)
              .map(
                (r) => `
                <div class="chart-tooltip-row">
                  <span class="chart-tooltip-dot" style="background:${escapeHtml(r.color)}"></span>
                  <span class="chart-tooltip-name">${escapeHtml(r.name)}</span>
                  <strong class="chart-tooltip-val">${Math.round(r.val)} TSS${
                    modeKey === 'cumulativeTss' && r.daily > 0
                      ? ` <small>(+${Math.round(r.daily)})</small>`
                      : ''
                  }</strong>
                </div>
              `
              )
              .join('')}
          </div>
        `;
        tooltip.hidden = false;

        const stageRect = stage.getBoundingClientRect();
        const pointerX = clientX - stageRect.left;
        const tipW = tooltip.offsetWidth || 195;
        const placeLeft = pointerX > stageRect.width * 0.58;
        const leftPx = placeLeft
          ? Math.max(8, pointerX - tipW - 14)
          : Math.min(stageRect.width - tipW - 8, pointerX + 14);
        tooltip.style.left = `${Math.round(leftPx)}px`;
        tooltip.style.top = '10px';
      };

      const hideTip = () => {
        crosshair.hidden = true;
        hoverDots.innerHTML = '';
        tooltip.hidden = true;
      };

      hitArea.addEventListener('pointermove', (e) => handleMove(e.clientX));
      hitArea.addEventListener('pointerdown', (e) => handleMove(e.clientX));
      hitArea.addEventListener('pointerleave', hideTip);
    }
  }

  /* ==================== 3. TRAINING BUDDIES ==================== */

  renderTrainingBuddies() {
    const wrap = this.els.statsBuddiesContainer;
    if (!wrap || !this.snapshot) return;

    const buddyData = this.snapshot.stats?.trainingBuddies;
    const allPairs = buddyData?.pairs || [];
    const perPlayer = buddyData?.perPlayer || [];
    const deviceMe = this.getDevicePlayer();

    const filteredPairs =
      this.buddyFilterPlayerId === 'all'
        ? allPairs
        : allPairs.filter(
            (p) =>
              p.playerA.id === this.buddyFilterPlayerId || p.playerB.id === this.buddyFilterPlayerId
          );

    const timestampHintHtml =
      buddyData && !buddyData.hasTimestampData
        ? `
          <div class="buddy-hint">
            Tip: Starší uložené tréninky zatím nemají přesný čas začátku — klikni nahoře na <strong>Synchronizovat</strong> a párování společných tréninků bude ještě přesnější.
          </div>
        `
        : '';

    if (filteredPairs.length === 0) {
      wrap.innerHTML = `
        ${timestampHintHtml}
        <div class="stats-empty">
          V tomto období a sportu jsme nenašli žádné společné tréninky. Zkus přepnout období na <strong>90 dní</strong> nebo <strong>Sezóna</strong> a sport na <strong>Celkový závod</strong>.
        </div>
      `;
      return;
    }

    const maxShared = Math.max(1, filteredPairs[0].sharedCount);

    const pairsHtml = filteredPairs
      .slice(0, 12)
      .map((pair, idx) => {
        // If filtering by specific player, always display that player first
        const swap =
          this.buddyFilterPlayerId !== 'all' && pair.playerB.id === this.buddyFilterPlayerId;
        const first = swap ? pair.playerB : pair.playerA;
        const second = swap ? pair.playerA : pair.playerB;
        const barPct = Math.max(12, Math.round((pair.sharedCount / maxShared) * 100));
        const isMyPair = deviceMe && (first.id === deviceMe.id || second.id === deviceMe.id);

        const sportBadges = Object.entries(pair.sportBreakdown || {})
          .sort((a, b) => b[1] - a[1])
          .map(([key, count]) => {
            const sp = SPORT_SHORT[key] || SPORT_SHORT.other;
            return `<span class="buddy-sport-tag" style="--tag-color:${sp.color}">${escapeHtml(sp.label)} ${count}×</span>`;
          })
          .join('');

        const matchBadges = [];
        if (pair.exactTimeMatches > 0) {
          matchBadges.push(`<span class="buddy-signal-tag">shoda času ${pair.exactTimeMatches}×</span>`);
        }
        if (pair.distanceMatches > 0) {
          matchBadges.push(`<span class="buddy-signal-tag">shoda km ${pair.distanceMatches}×</span>`);
        }

        const recentHtml = (pair.recentShared || [])
          .slice(0, 3)
          .map((s) => {
            const parts = [formatShortDate(s.date)];
            if (s.startTime) parts.push(s.startTime);
            parts.push(s.sportLabel);
            parts.push(formatDurationMin(s.durationMin));
            if (s.km) parts.push(`${s.km} km`);
            return `<span class="buddy-session-pill">${escapeHtml(parts.join(' · '))}</span>`;
          })
          .join('');

        return `
          <article class="buddy-card ${isMyPair ? 'is-me-pair' : ''}">
            <div class="buddy-card-top">
              <div class="buddy-pair-identity">
                <span class="buddy-rank">#${idx + 1}</span>
                <div class="buddy-avatars" aria-hidden="true">
                  <span class="cap-chip buddy-avatar" style="background:${escapeHtml(first.color)}">${escapeHtml(first.capNumber)}</span>
                  <span class="cap-chip buddy-avatar buddy-avatar-b" style="background:${escapeHtml(second.color)}">${escapeHtml(second.capNumber)}</span>
                </div>
                <div class="buddy-names">
                  <strong>
                    ${escapeHtml(first.name)}
                    <span class="buddy-amp">&amp;</span>
                    ${escapeHtml(second.name)}
                    ${isMyPair ? '<span class="me-pill">Ty</span>' : ''}
                  </strong>
                  <div class="buddy-tags-row">
                    ${sportBadges}
                    ${matchBadges.join('')}
                  </div>
                </div>
              </div>
              <div class="buddy-count-box">
                <strong class="buddy-count-val">${pair.sharedCount}×</strong>
                <span class="buddy-count-sub">${pair.sharedHours} h spolu</span>
              </div>
            </div>
            <div class="buddy-affinity-track" aria-hidden="true">
              <div class="buddy-affinity-fill" style="width:${barPct}%; background: linear-gradient(90deg, ${escapeHtml(first.color)}, ${escapeHtml(second.color)})"></div>
            </div>
            ${recentHtml ? `<div class="buddy-recent-list">${recentHtml}</div>` : ''}
          </article>
        `;
      })
      .join('');

    const topBuddySummaryHtml =
      this.buddyFilterPlayerId === 'all' && perPlayer.length > 0
        ? `
          <div class="buddy-summary-block">
            <h3 class="buddy-summary-title">Nejčastější parťák každého hráče</h3>
            <div class="buddy-summary-grid">
              ${perPlayer
                .map((row) => {
                  const b = row.bestBuddy;
                  const sp = SPORT_SHORT[b.topSport] || SPORT_SHORT.other;
                  const isMe = deviceMe && row.playerId === deviceMe.id;
                  return `
                    <button
                      type="button"
                      class="buddy-mini-card ${isMe ? 'is-me-pair' : ''}"
                      data-focus-player="${escapeHtml(row.playerId)}"
                    >
                      <div class="buddy-mini-left">
                        <span class="pie-legend-dot" style="background:${escapeHtml(row.color)}"></span>
                        <strong>${escapeHtml(row.name)}</strong>
                      </div>
                      <span class="buddy-mini-arrow" aria-hidden="true">→</span>
                      <div class="buddy-mini-right">
                        <span class="pie-legend-dot" style="background:${escapeHtml(b.color)}"></span>
                        <span>${escapeHtml(b.name)}</span>
                        <strong style="color:${sp.color}">${b.sharedCount}×</strong>
                      </div>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    wrap.innerHTML = `
      ${timestampHintHtml}
      <div class="buddy-pairs-grid">${pairsHtml}</div>
      ${topBuddySummaryHtml}
    `;

    wrap.querySelectorAll('[data-focus-player]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.focusPlayer;
        if (!pid) return;
        this.buddyFilterPlayerId = pid;
        if (this.els.statsBuddyPlayerFilter) {
          this.els.statsBuddyPlayerFilter.value = pid;
        }
        this.renderTrainingBuddies();
      });
    });
  }
}
