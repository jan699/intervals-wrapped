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
    this.heatmapTarget = 'team';
    this.duelPlayerA = null;
    this.duelPlayerB = null;
    this.expandedCards = new Set();

    this.bindControls();
  }

  attachMobileExpandToggle(wrap, cardKey, listSelector, hiddenCount, nounPlural = 'hráče') {
    const btn = wrap.querySelector(`[data-expand-card="${cardKey}"]`);
    const listEl = wrap.querySelector(listSelector);
    if (!btn || !listEl) return;

    btn.addEventListener('click', () => {
      const nextExpanded = !this.expandedCards.has(cardKey);
      if (nextExpanded) {
        this.expandedCards.add(cardKey);
      } else {
        this.expandedCards.delete(cardKey);
      }
      listEl.classList.toggle('is-mobile-collapsed', !nextExpanded);
      btn.setAttribute('aria-expanded', String(nextExpanded));
      btn.textContent = nextExpanded
        ? 'Zobrazit méně ▴'
        : `Zobrazit další ${nounPlural} (+${hiddenCount}) ▾`;
    });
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

    if (this.els.statsHeatmapPlayerSelect) {
      this.els.statsHeatmapPlayerSelect.addEventListener('change', () => {
        this.heatmapTarget = this.els.statsHeatmapPlayerSelect.value || 'team';
        this.renderHeatmap();
      });
    }

    if (this.els.statsDuelPlayerA) {
      this.els.statsDuelPlayerA.addEventListener('change', () => {
        this.duelPlayerA = this.els.statsDuelPlayerA.value;
        this.renderDuel();
      });
    }

    if (this.els.statsDuelPlayerB) {
      this.els.statsDuelPlayerB.addEventListener('change', () => {
        this.duelPlayerB = this.els.statsDuelPlayerB.value;
        this.renderDuel();
      });
    }

    if (this.els.statsDuelSwapBtn) {
      this.els.statsDuelSwapBtn.addEventListener('click', () => {
        const tmp = this.duelPlayerA;
        this.duelPlayerA = this.duelPlayerB;
        this.duelPlayerB = tmp;
        this.syncDuelSelectors();
        this.renderDuel();
      });
    }
  }

  update(snapshot) {
    this.snapshot = snapshot;
    if (!snapshot) return;

    const series = snapshot.stats?.tssCurves?.series || [];
    const currentIds = new Set(series.map((s) => s.playerId));
    for (const id of [...this.hiddenSeriesIds]) {
      if (!currentIds.has(id)) this.hiddenSeriesIds.delete(id);
    }
    if (this.buddyFilterPlayerId !== 'all' && !currentIds.has(this.buddyFilterPlayerId)) {
      this.buddyFilterPlayerId = 'all';
    }
    if (this.heatmapTarget !== 'team' && !currentIds.has(this.heatmapTarget)) {
      this.heatmapTarget = 'team';
    }

    // Default Duel 1v1 players smartly (device player vs leader/rival, or #1 vs #2)
    if (!this.duelPlayerA || !currentIds.has(this.duelPlayerA)) {
      const me = this.getDevicePlayer();
      this.duelPlayerA = me && currentIds.has(me.id) ? me.id : series[0]?.playerId || null;
    }
    if (!this.duelPlayerB || !currentIds.has(this.duelPlayerB) || this.duelPlayerB === this.duelPlayerA) {
      const rival = series.find((s) => s.playerId !== this.duelPlayerA);
      this.duelPlayerB = rival?.playerId || series[0]?.playerId || null;
    }

    this.syncPlayerSelectors();
    this.renderPieChart();
    this.renderTssCurves();
    this.renderHeatmap();
    this.renderFormStatus();
    this.renderDuel();
    this.renderTrainingBuddies();
  }

  syncPlayerSelectors() {
    if (!this.snapshot) return;
    const series = this.snapshot.stats?.tssCurves?.series || [];

    if (this.els.statsBuddyPlayerFilter) {
      this.els.statsBuddyPlayerFilter.innerHTML = [
        '<option value="all">Všichni hráči</option>',
        ...series.map((s) => `<option value="${escapeHtml(s.playerId)}">${escapeHtml(s.name)}</option>`),
      ].join('');
      this.els.statsBuddyPlayerFilter.value = this.buddyFilterPlayerId;
    }

    if (this.els.statsHeatmapPlayerSelect) {
      this.els.statsHeatmapPlayerSelect.innerHTML = [
        '<option value="team">Celý tým (součet)</option>',
        ...series.map((s) => `<option value="${escapeHtml(s.playerId)}">${escapeHtml(s.name)}</option>`),
      ].join('');
      this.els.statsHeatmapPlayerSelect.value = this.heatmapTarget;
    }

    this.syncDuelSelectors();
  }

  syncDuelSelectors() {
    if (!this.snapshot) return;
    const series = this.snapshot.stats?.tssCurves?.series || [];
    const optionsHtml = series
      .map((s) => `<option value="${escapeHtml(s.playerId)}">${escapeHtml(s.name)}</option>`)
      .join('');

    if (this.els.statsDuelPlayerA) {
      this.els.statsDuelPlayerA.innerHTML = optionsHtml;
      if (this.duelPlayerA) this.els.statsDuelPlayerA.value = this.duelPlayerA;
    }
    if (this.els.statsDuelPlayerB) {
      this.els.statsDuelPlayerB.innerHTML = optionsHtml;
      if (this.duelPlayerB) this.els.statsDuelPlayerB.value = this.duelPlayerB;
    }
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

    const MOBILE_LIMIT = 2;
    const pieHasExtra = slices.length > MOBILE_LIMIT;
    const pieExpanded = this.expandedCards.has('pie');
    const pieHiddenCount = slices.length - MOBILE_LIMIT;

    const legendHtml = slices
      .map((sl, idx) => {
        const pct = Math.round(sl.share * 1000) / 10;
        const extraCls = idx >= MOBILE_LIMIT ? ' mobile-extra-item' : '';
        return `
          <button
            type="button"
            class="pie-legend-row${extraCls}"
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

    const pieExpandBtnHtml = pieHasExtra
      ? `<button type="button" class="btn btn-ghost btn-sm stats-mobile-expand-btn" data-expand-card="pie" aria-expanded="${String(
          pieExpanded
        )}">${pieExpanded ? 'Zobrazit méně ▴' : `Zobrazit další hráče (+${pieHiddenCount}) ▾`}</button>`
      : '';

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
        <div class="pie-legend${pieHasExtra && !pieExpanded ? ' is-mobile-collapsed' : ''}">${legendHtml}</div>
      </div>
      ${pieExpandBtnHtml}
    `;

    if (pieHasExtra) {
      this.attachMobileExpandToggle(wrap, 'pie', '.pie-legend', pieHiddenCount, 'hráče');
    }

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
    const me = this.getDevicePlayer?.();
    const focusPlayer =
      (me && allSeries.find((s) => s.playerId === me.id)) || allSeries[0];
    const hasHidden = this.hiddenSeriesIds.size > 0;
    const isSingleFocus =
      allSeries.length >= 3 && this.hiddenSeriesIds.size >= allSeries.length - 1;
    let quickChipHtml = '';
    if (allSeries.length >= 3 && focusPlayer) {
      const focusLabel =
        me && focusPlayer.playerId === me.id
          ? 'Jen já'
          : `Jen ${escapeHtml(String(focusPlayer.name || '').split(' ')[0] || '1.')}`;
      quickChipHtml = `
        <button
          type="button"
          class="curve-chip is-quick-toggle ${isSingleFocus ? 'is-active' : ''}"
          data-quick-curves-toggle="1"
          aria-pressed="${String(isSingleFocus)}"
        >
          ${isSingleFocus ? 'Zobrazit všechny' : focusLabel}
        </button>
      `;
      if (hasHidden && !isSingleFocus) {
        quickChipHtml += `
          <button
            type="button"
            class="curve-chip is-quick-toggle"
            data-quick-curves-reset="1"
          >
            Všichni
          </button>
        `;
      }
    }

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
        ${quickChipHtml}${chipsHtml}
      </div>
    `;

    // Wire quick toggle & reset chips
    const quickToggleBtn = wrap.querySelector('[data-quick-curves-toggle]');
    if (quickToggleBtn && focusPlayer) {
      quickToggleBtn.addEventListener('click', () => {
        if (this.hiddenSeriesIds.size >= allSeries.length - 1) {
          this.hiddenSeriesIds.clear();
        } else {
          this.hiddenSeriesIds = new Set(
            allSeries.filter((s) => s.playerId !== focusPlayer.playerId).map((s) => s.playerId)
          );
        }
        this.renderTssCurves();
      });
    }
    const quickResetBtn = wrap.querySelector('[data-quick-curves-reset]');
    if (quickResetBtn) {
      quickResetBtn.addEventListener('click', () => {
        this.hiddenSeriesIds.clear();
        this.renderTssCurves();
      });
    }

    // Wire chip toggling & hover focus
    const seriesEls = wrap.querySelectorAll('.curve-series');
    wrap.querySelectorAll('.curve-chip[data-player-id]').forEach((chip) => {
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

    const MOBILE_LIMIT = 2;
    const displayedPairs = filteredPairs.slice(0, 12);
    const pairsHasExtra = displayedPairs.length > MOBILE_LIMIT;
    const pairsExpanded = this.expandedCards.has('buddiesPairs');
    const pairsHiddenCount = displayedPairs.length - MOBILE_LIMIT;

    const pairsHtml = displayedPairs
      .map((pair, idx) => {
        // If filtering by specific player, always display that player first
        const swap =
          this.buddyFilterPlayerId !== 'all' && pair.playerB.id === this.buddyFilterPlayerId;
        const first = swap ? pair.playerB : pair.playerA;
        const second = swap ? pair.playerA : pair.playerB;
        const barPct = Math.max(12, Math.round((pair.sharedCount / maxShared) * 100));
        const isMyPair = deviceMe && (first.id === deviceMe.id || second.id === deviceMe.id);
        const extraCls = idx >= MOBILE_LIMIT ? ' mobile-extra-item' : '';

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
          <article class="buddy-card ${isMyPair ? 'is-me-pair' : ''}${extraCls}">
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

    const pairsExpandBtnHtml = pairsHasExtra
      ? `<button type="button" class="btn btn-ghost btn-sm stats-mobile-expand-btn" data-expand-card="buddiesPairs" aria-expanded="${String(
          pairsExpanded
        )}">${pairsExpanded ? 'Zobrazit méně ▴' : `Zobrazit další dvojice (+${pairsHiddenCount}) ▾`}</button>`
      : '';

    const summaryHasExtra = perPlayer.length > MOBILE_LIMIT;
    const summaryExpanded = this.expandedCards.has('buddiesSummary');
    const summaryHiddenCount = perPlayer.length - MOBILE_LIMIT;

    const topBuddySummaryHtml =
      this.buddyFilterPlayerId === 'all' && perPlayer.length > 0
        ? `
          <div class="buddy-summary-block">
            <h3 class="buddy-summary-title">Nejčastější parťák každého hráče</h3>
            <div class="buddy-summary-grid${summaryHasExtra && !summaryExpanded ? ' is-mobile-collapsed' : ''}">
              ${perPlayer
                .map((row, idx) => {
                  const b = row.bestBuddy;
                  const sp = SPORT_SHORT[b.topSport] || SPORT_SHORT.other;
                  const isMe = deviceMe && row.playerId === deviceMe.id;
                  const extraCls = idx >= MOBILE_LIMIT ? ' mobile-extra-item' : '';
                  return `
                    <button
                      type="button"
                      class="buddy-mini-card ${isMe ? 'is-me-pair' : ''}${extraCls}"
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
            ${
              summaryHasExtra
                ? `<button type="button" class="btn btn-ghost btn-sm stats-mobile-expand-btn" data-expand-card="buddiesSummary" aria-expanded="${String(
                    summaryExpanded
                  )}">${summaryExpanded ? 'Zobrazit méně ▴' : `Zobrazit další hráče (+${summaryHiddenCount}) ▾`}</button>`
                : ''
            }
          </div>
        `
        : '';

    wrap.innerHTML = `
      ${timestampHintHtml}
      <div class="buddy-pairs-grid${pairsHasExtra && !pairsExpanded ? ' is-mobile-collapsed' : ''}">${pairsHtml}</div>
      ${pairsExpandBtnHtml}
      ${topBuddySummaryHtml}
    `;

    if (pairsHasExtra) {
      this.attachMobileExpandToggle(wrap, 'buddiesPairs', '.buddy-pairs-grid', pairsHiddenCount, 'dvojice');
    }
    if (this.buddyFilterPlayerId === 'all' && summaryHasExtra) {
      this.attachMobileExpandToggle(wrap, 'buddiesSummary', '.buddy-summary-grid', summaryHiddenCount, 'hráče');
    }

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

  /* ==================== 4. CONSISTENCY HEATMAP (+ SUBTLE PLANNED) ==================== */

  renderHeatmap() {
    const wrap = this.els.statsHeatmapContainer;
    if (!wrap || !this.snapshot) return;

    const hm = this.snapshot.stats?.heatmap;
    if (!hm || !Array.isArray(hm.dates) || hm.dates.length === 0) {
      wrap.innerHTML = `<div class="stats-empty">Zatím nejsou k dispozici žádná kalendářní data.</div>`;
      return;
    }

    const dayDataMap =
      this.heatmapTarget === 'team' ? hm.teamDays || {} : hm.byPlayer?.[this.heatmapTarget] || {};
    const today = hm.today || '';
    const dates = hm.dates;
    const weekCount = Math.ceil(dates.length / 7);

    // Determine dynamic intensity scale (90th percentile / max completed TSS)
    const activeTssVals = Object.entries(dayDataMap)
      .filter(([d, c]) => d <= today && (c.tss || 0) > 0)
      .map(([, c]) => c.tss)
      .sort((a, b) => a - b);
    const maxScale =
      activeTssVals.length > 0
        ? Math.max(40, activeTssVals[Math.min(activeTssVals.length - 1, Math.floor(activeTssVals.length * 0.9))])
        : 100;

    const getLevel = (tss) => {
      if (!tss || tss <= 0) return 0;
      const ratio = tss / maxScale;
      if (ratio < 0.28) return 1;
      if (ratio < 0.58) return 2;
      if (ratio < 0.88) return 3;
      return 4;
    };

    const MONTHS_CS = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
    const DAYS_CS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];

    let activeDaysCount = 0;
    let totalCompletedTss = 0;
    let upcomingPlannedCount = 0;

    for (const d of dates) {
      const c = dayDataMap[d];
      if (!c) continue;
      if (d <= today && c.count > 0) {
        activeDaysCount += 1;
        totalCompletedTss += c.tss || 0;
      }
      if (d >= today && c.plannedCount > 0) {
        upcomingPlannedCount += c.plannedCount;
      }
    }

    // Build week columns (7 rows each: Mon..Sun)
    const weeksHtml = [];
    const monthLabelsHtml = [];
    let lastMonth = -1;

    for (let w = 0; w < weekCount; w += 1) {
      const weekDates = dates.slice(w * 7, w * 7 + 7);
      const firstDate = weekDates[0];
      const monthIdx = Number(firstDate.slice(5, 7)) - 1;
      const isFutureWeek = firstDate > today;
      const containsToday = weekDates.includes(today);

      if (monthIdx !== lastMonth) {
        monthLabelsHtml.push(`<span class="hm-month-label" style="grid-column:${w + 1}">${MONTHS_CS[monthIdx] || ''}</span>`);
        lastMonth = monthIdx;
      }

      const cellsHtml = weekDates
        .map((day, rowIdx) => {
          const c = dayDataMap[day] || null;
          const isFuture = day > today;
          const isToday = day === today;
          const hasCompleted = Boolean(c && (c.count > 0 || c.tss > 0));
          const hasPlanned = Boolean(c && c.plannedCount > 0);
          const lvl = hasCompleted ? getLevel(c.tss) : 0;

          const classes = ['hm-cell', `hm-lvl-${lvl}`];
          if (isToday) classes.push('is-today');
          if (isFuture) classes.push('is-future');
          if (hasPlanned && !hasCompleted) classes.push('is-planned-only');
          if (hasPlanned && hasCompleted) classes.push('has-planned-dot');
          if (c?.hasRace) classes.push('has-planned-race');

          const dayName = DAYS_CS[rowIdx];
          return `
            <button
              type="button"
              class="${classes.join(' ')}"
              data-hm-date="${day}"
              data-hm-day="${dayName}"
              aria-label="${dayName} ${escapeHtml(formatFullDate(day))}"
            ></button>
          `;
        })
        .join('');

      weeksHtml.push(`
        <div class="hm-week ${isFutureWeek ? 'is-future-week' : ''} ${containsToday ? 'is-current-week' : ''}">
          ${cellsHtml}
        </div>
      `);
    }

    wrap.innerHTML = `
      <div class="hm-stats-strip">
        <span class="hm-kpi"><strong>${activeDaysCount}</strong> aktivních dnů</span>
        <span class="hm-kpi"><strong>${Math.round(totalCompletedTss)} TSS</strong> celkem v kalendáři</span>
        <span class="hm-kpi is-muted"><strong>${upcomingPlannedCount}</strong> naplánovaných tréninků před námi</span>
      </div>
      <div class="hm-scroll">
        <div class="hm-calendar">
          <div class="hm-months-row" style="grid-template-columns: repeat(${weekCount}, 1fr)">
            ${monthLabelsHtml.join('')}
          </div>
          <div class="hm-body">
            <div class="hm-dow-col" aria-hidden="true">
              <span>Po</span>
              <span></span>
              <span>St</span>
              <span></span>
              <span>Pá</span>
              <span></span>
              <span>Ne</span>
            </div>
            <div class="hm-weeks-grid" style="grid-template-columns: repeat(${weekCount}, minmax(15px, 1fr))">
              ${weeksHtml.join('')}
            </div>
          </div>
        </div>
      </div>
      <div class="hm-footer">
        <div class="hm-detail-readout" id="hmDetailReadout">
          Najeď nebo klikni na libovolný den pro detail odtrénovaných i naplánovaných aktivit.
        </div>
        <div class="hm-legend" aria-hidden="true">
          <span>Méně</span>
          <i class="hm-swatch hm-lvl-0"></i>
          <i class="hm-swatch hm-lvl-1"></i>
          <i class="hm-swatch hm-lvl-2"></i>
          <i class="hm-swatch hm-lvl-3"></i>
          <i class="hm-swatch hm-lvl-4"></i>
          <span>Více</span>
          <span class="hm-legend-sep">·</span>
          <i class="hm-swatch is-planned-only"></i>
          <span>Plán</span>
        </div>
      </div>
    `;

    const readoutEl = wrap.querySelector('#hmDetailReadout');
    const cells = wrap.querySelectorAll('.hm-cell');

    const showDayDetail = (cellEl) => {
      if (!readoutEl || !cellEl) return;
      const day = cellEl.dataset.hmDate;
      const dayName = cellEl.dataset.hmDay || '';
      const c = dayDataMap[day];
      const isToday = day === today;
      const isFuture = day > today;

      cells.forEach((el) => el.classList.toggle('is-focused', el === cellEl));

      const dateLabel = `<strong>${escapeHtml(dayName)} ${escapeHtml(formatFullDate(day))}${
        isToday ? ' (dnes)' : ''
      }</strong>`;

      const parts = [];
      if (c && (c.count > 0 || c.tss > 0)) {
        const wList = c.workouts && c.workouts.length > 0 ? ` (${c.workouts.join(', ')})` : '';
        parts.push(
          `<span class="hm-readout-done">${c.tss} TSS · ${c.hours} h · ${c.count}× trénink${escapeHtml(wList)}</span>`
        );
      }
      if (c && c.plannedCount > 0) {
        const pList = c.plannedNames && c.plannedNames.length > 0 ? `: ${c.plannedNames.join(', ')}` : '';
        const est = c.plannedTss > 0 ? ` (~${c.plannedTss} TSS)` : '';
        parts.push(
          `<span class="hm-readout-plan">Plán${escapeHtml(pList)}${escapeHtml(est)}</span>`
        );
      }
      if (parts.length === 0) {
        parts.push(
          `<span class="hm-readout-empty">${isFuture ? 'Volný den (bez plánu)' : 'Odpočinkový den'}</span>`
        );
      }

      readoutEl.innerHTML = `${dateLabel} · ${parts.join(' · ')}`;
    };

    cells.forEach((cellEl) => {
      cellEl.addEventListener('mouseenter', () => showDayDetail(cellEl));
      cellEl.addEventListener('click', () => showDayDetail(cellEl));
    });
  }

  /* ==================== 5. FORMA VS. ÚNAVA (CTL / ATL / TSB) ==================== */

  renderFormStatus() {
    const wrap = this.els.statsFormContainer;
    if (!wrap || !this.snapshot) return;

    const formData = this.snapshot.stats?.formStatus;
    const rows = formData?.rows || [];
    const summary = formData?.summary || { fresh: 0, neutral: 0, optimal: 0, fatigue: 0 };
    const deviceMe = this.getDevicePlayer();

    if (rows.length === 0) {
      wrap.innerHTML = `<div class="stats-empty">Zatím nejsou k dispozici žádná data o kondici a únavě.</div>`;
      return;
    }

    const tsbToPct = (tsb) => {
      // Scale TSB from -40 (0%) to +30 (100%)
      const clamped = Math.max(-40, Math.min(30, Number(tsb) || 0));
      return ((clamped + 40) / 70) * 100;
    };

    const MOBILE_LIMIT = 2;
    const formHasExtra = rows.length > MOBILE_LIMIT;
    const formExpanded = this.expandedCards.has('form');
    const formHiddenCount = rows.length - MOBILE_LIMIT;

    const rowsHtml = rows
      .map((r, idx) => {
        const isMe = deviceMe && deviceMe.id === r.playerId;
        const pct = tsbToPct(r.tsb);
        const tsbText = r.zone === 'nodata' ? '–' : `${r.tsb > 0 ? '+' : ''}${r.tsb}`;
        const deltaHtml =
          r.ctlDelta7d !== null && r.zone !== 'nodata'
            ? `<span class="form-delta ${r.ctlDelta7d >= 0 ? 'is-up' : 'is-down'}">${
                r.ctlDelta7d >= 0 ? '+' : ''
              }${r.ctlDelta7d} / 7d</span>`
            : '';
        const extraCls = idx >= MOBILE_LIMIT ? ' mobile-extra-item' : '';

        return `
          <div class="form-row ${isMe ? 'is-me-pair' : ''}${extraCls}" data-open-player="${escapeHtml(r.playerId)}">
            <div class="form-player">
              <span class="cap-chip" style="background:${escapeHtml(r.color)}">${escapeHtml(r.capNumber)}</span>
              <div class="form-player-info">
                <strong>${escapeHtml(r.name)} ${isMe ? '<span class="me-pill">Ty</span>' : ''}</strong>
                <span class="form-zone-pill tone-${escapeHtml(r.zoneTone)}">${escapeHtml(r.zoneLabel)}</span>
              </div>
            </div>

            <div class="form-metrics">
              <div class="form-metric-cell">
                <small>Kondice (CTL)</small>
                <strong>${r.zone === 'nodata' ? '–' : r.ctl} ${deltaHtml}</strong>
              </div>
              <div class="form-metric-cell">
                <small>Únava (ATL)</small>
                <strong>${r.zone === 'nodata' ? '–' : r.atl}</strong>
              </div>
              <div class="form-metric-cell">
                <small>Forma (TSB)</small>
                <strong class="tsb-val tone-${escapeHtml(r.zoneTone)}">${tsbText}</strong>
              </div>
            </div>

            <div class="form-gauge-wrap" title="Forma (TSB): ${tsbText}">
              <div class="form-gauge-track">
                <span class="fg-seg fg-fatigue" style="width:21.4%"></span>
                <span class="fg-seg fg-optimal" style="width:21.4%"></span>
                <span class="fg-seg fg-neutral" style="width:21.4%"></span>
                <span class="fg-seg fg-fresh" style="width:21.4%"></span>
                <span class="fg-seg fg-transition" style="width:14.4%"></span>
                ${
                  r.zone !== 'nodata'
                    ? `<span class="form-gauge-pin" style="left:${pct.toFixed(1)}%"></span>`
                    : ''
                }
              </div>
              <div class="form-gauge-scale">
                <span>-40 únava</span>
                <span>0</span>
                <span>+30 svěží</span>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    const formExpandBtnHtml = formHasExtra
      ? `<button type="button" class="btn btn-ghost btn-sm stats-mobile-expand-btn" data-expand-card="form" aria-expanded="${String(
          formExpanded
        )}">${formExpanded ? 'Zobrazit méně ▴' : `Zobrazit další hráče (+${formHiddenCount}) ▾`}</button>`
      : '';

    wrap.innerHTML = `
      <div class="form-summary-strip">
        <span class="form-zone-pill tone-fresh">Svěží: ${summary.fresh}</span>
        <span class="form-zone-pill tone-neutral">Vyváženo: ${summary.neutral}</span>
        <span class="form-zone-pill tone-optimal">Optimální trénink: ${summary.optimal}</span>
        <span class="form-zone-pill tone-fatigue">Vysoká únava: ${summary.fatigue}</span>
      </div>
      <div class="form-list${formHasExtra && !formExpanded ? ' is-mobile-collapsed' : ''}">${rowsHtml}</div>
      ${formExpandBtnHtml}
    `;

    if (formHasExtra) {
      this.attachMobileExpandToggle(wrap, 'form', '.form-list', formHiddenCount, 'hráče');
    }

    wrap.querySelectorAll('[data-open-player]').forEach((rowEl) => {
      rowEl.addEventListener('click', () => this.onSelectPlayer(rowEl.dataset.openPlayer));
    });
  }

  /* ==================== 6. DUEL 1v1 ==================== */

  renderDuel() {
    const wrap = this.els.statsDuelContainer;
    if (!wrap || !this.snapshot) return;

    const series = this.snapshot.stats?.tssCurves?.series || [];
    const dates = this.snapshot.stats?.tssCurves?.dates || [];
    const standings = this.snapshot.standings || [];

    if (series.length < 2) {
      wrap.innerHTML = `<div class="stats-empty">Pro Duel 1 na 1 jsou potřeba alespoň dva hráči v místnosti.</div>`;
      return;
    }

    const sA = series.find((s) => s.playerId === this.duelPlayerA) || series[0];
    const sB = series.find((s) => s.playerId === this.duelPlayerB) || series[1];
    const stA = standings.find((p) => p.id === sA.playerId) || {};
    const stB = standings.find((p) => p.id === sB.playerId) || {};

    // Check shared workouts between A and B
    const pair = (this.snapshot.stats?.trainingBuddies?.pairs || []).find(
      (p) =>
        (p.playerA.id === sA.playerId && p.playerB.id === sB.playerId) ||
        (p.playerA.id === sB.playerId && p.playerB.id === sA.playerId)
    );

    const compareRows = [
      { label: 'Zátěž (TSS)', a: sA.totalTss, b: sB.totalTss, fmt: (v) => `${Math.round(v)} TSS` },
      { label: 'Čas tréninku', a: sA.totalHours, b: sB.totalHours, fmt: (v) => `${v} h` },
      { label: 'Vzdálenost', a: sA.totalDistance, b: sB.totalDistance, fmt: (v) => `${v} km` },
      { label: 'Počet tréninků', a: sA.totalSessions, b: sB.totalSessions, fmt: (v) => `${v}×` },
      { label: 'Kondice (CTL)', a: stA.wellness?.ctl || 0, b: stB.wellness?.ctl || 0, fmt: (v) => `${v}` },
      { label: 'Nejdelší série', a: stA.streak || 0, b: stB.streak || 0, fmt: (v) => `${v} d` },
    ];

    let winsA = 0;
    let winsB = 0;
    const barsHtml = compareRows
      .map((row) => {
        if (row.a > row.b) winsA += 1;
        else if (row.b > row.a) winsB += 1;
        const sum = Math.max(0.001, row.a + row.b);
        const pctA = row.a === 0 && row.b === 0 ? 50 : Math.round((row.a / sum) * 100);
        const pctB = 100 - pctA;
        return `
          <div class="duel-stat-row">
            <strong class="duel-val-a ${row.a > row.b ? 'is-win' : ''}">${escapeHtml(row.fmt(row.a))}</strong>
            <div class="duel-bar-center">
              <span class="duel-stat-label">${escapeHtml(row.label)}</span>
              <div class="duel-tug-track">
                <div class="duel-tug-a" style="width:${pctA}%; background:${escapeHtml(sA.color)}"></div>
                <div class="duel-tug-b" style="width:${pctB}%; background:${escapeHtml(sB.color)}"></div>
              </div>
            </div>
            <strong class="duel-val-b ${row.b > row.a ? 'is-win' : ''}">${escapeHtml(row.fmt(row.b))}</strong>
          </div>
        `;
      })
      .join('');

    // Dual-curve SVG comparing A vs B cumulative TSS
    const valsA = sA.cumulativeTss || [];
    const valsB = sB.cumulativeTss || [];
    const rawMax = Math.max(10, ...valsA, ...valsB);
    const yMax = niceMaxTick(rawMax);
    const W = 520;
    const H = 205;
    const padL = 42;
    const padR = 16;
    const padT = 14;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const xFor = (idx) => (dates.length <= 1 ? padL + plotW / 2 : padL + (idx / (dates.length - 1)) * plotW);
    const yFor = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;

    const ptsA = valsA.map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`).join(' ');
    const ptsB = valsB.map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`).join(' ');

    const gridLines = [0, 0.5, 1]
      .map((frac) => {
        const val = Math.round(yMax * frac);
        const y = yFor(val);
        return `
          <line class="chart-grid-line" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" />
          <text class="chart-axis-text" x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${val}</text>
        `;
      })
      .join('');

    const xLabelStart = dates[0] ? formatShortDate(dates[0]) : '';
    const xLabelMid = dates[Math.floor(dates.length / 2)] ? formatShortDate(dates[Math.floor(dates.length / 2)]) : '';
    const xLabelEnd = dates[dates.length - 1] ? formatShortDate(dates[dates.length - 1]) : '';

    // Sport breakdown side-by-side
    const sportKeys = ['water', 'cycling', 'strength', 'running', 'nordic'];
    const sportRowsHtml = sportKeys
      .map((key) => {
        const sp = SPORT_SHORT[key];
        const aVal = stA.layerStats?.[key]?.load || 0;
        const bVal = stB.layerStats?.[key]?.load || 0;
        if (aVal === 0 && bVal === 0) return '';
        return `
          <div class="duel-sport-pill">
            <span class="duel-sport-val" style="color:${escapeHtml(sA.color)}">${aVal}</span>
            <span class="duel-sport-name" style="border-color:${sp.color}">${escapeHtml(sp.label)}</span>
            <span class="duel-sport-val" style="color:${escapeHtml(sB.color)}">${bVal}</span>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    wrap.innerHTML = `
      <div class="duel-banner">
        <div class="duel-side">
          <span class="cap-chip" style="background:${escapeHtml(sA.color)}">${escapeHtml(sA.capNumber)}</span>
          <div>
            <strong>${escapeHtml(sA.name)}</strong>
            <small>${winsA} výher ze 6 metrik</small>
          </div>
        </div>
        <div class="duel-vs-badge">
          <strong>${winsA} : ${winsB}</strong>
          <span>${
            pair
              ? `${pair.sharedCount}× spolu (${pair.sharedHours} h)`
              : sA.playerId === sB.playerId
              ? 'Stejný hráč'
              : '0 společných'
          }</span>
        </div>
        <div class="duel-side is-right">
          <div>
            <strong>${escapeHtml(sB.name)}</strong>
            <small>${winsB} výher ze 6 metrik</small>
          </div>
          <span class="cap-chip" style="background:${escapeHtml(sB.color)}">${escapeHtml(sB.capNumber)}</span>
        </div>
      </div>

      <div class="duel-grid">
        <div class="duel-bars">${barsHtml}</div>
        <div class="duel-chart-box">
          <div class="duel-chart-head">
            <span>Kumulativní TSS v období</span>
            <div class="duel-chart-legend">
              <span><i style="background:${escapeHtml(sA.color)}"></i>${escapeHtml(sA.name)}</span>
              <span><i style="background:${escapeHtml(sB.color)}"></i>${escapeHtml(sB.name)}</span>
            </div>
          </div>
          <svg class="curve-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Porovnání křivek TSS 1 na 1">
            ${gridLines}
            <text class="chart-axis-text" x="${padL}" y="${H - 8}" text-anchor="start">${escapeHtml(xLabelStart)}</text>
            <text class="chart-axis-text" x="${(padL + plotW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${escapeHtml(xLabelMid)}</text>
            <text class="chart-axis-text" x="${W - padR}" y="${H - 8}" text-anchor="end">${escapeHtml(xLabelEnd)}</text>
            <polyline fill="none" stroke="${escapeHtml(sB.color)}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${ptsB}" />
            <polyline fill="none" stroke="${escapeHtml(sA.color)}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${ptsA}" />
          </svg>
          ${sportRowsHtml ? `<div class="duel-sports-row">${sportRowsHtml}</div>` : ''}
        </div>
      </div>
    `;
  }
}
