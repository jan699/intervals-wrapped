/**
 * High-resolution HTML5 Canvas PNG Poster generator (1080x1920, 9:16 story format).
 * Supports 3 editorial themes: 'carbon', 'paper', 'lime'.
 */

import { fmtInt, fmtDec1 } from './format.js';

export const POSTER_THEMES = {
  carbon: {
    id: 'carbon',
    label: 'Carbon',
    bg: '#0E1113',
    surface: '#171B1F',
    fg: '#F4F1EA',
    muted: '#9CA3AF',
    accent: '#FF4D24',
    accent2: '#D4F542',
    divider: 'rgba(244, 241, 234, 0.12)',
  },
  paper: {
    id: 'paper',
    label: 'Paper',
    bg: '#F4F0E8',
    surface: '#EAE4D7',
    fg: '#121417',
    muted: '#57534E',
    accent: '#D93E1A',
    accent2: '#155E75',
    divider: 'rgba(18, 20, 23, 0.14)',
  },
  lime: {
    id: 'lime',
    label: 'Alpine Lime',
    bg: '#D4F542',
    surface: '#C2E332',
    fg: '#111510',
    muted: '#3F4A24',
    accent: '#111510',
    accent2: '#FF4D24',
    divider: 'rgba(17, 21, 16, 0.16)',
  },
};

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function addSubtleGrain(ctx, width, height) {
  const step = 4;
  ctx.save();
  for (let y = 0; y < height; y += step * 3) {
    for (let x = 0; x < width; x += step * 3) {
      const alpha = ((x * 17 + y * 31) % 100) < 35 ? 0.025 : 0;
      if (alpha > 0) {
        ctx.fillStyle = `rgba(128,128,128,${alpha})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  ctx.restore();
}

export function renderWrappedPosterCanvas(wrapped, themeKey = 'carbon') {
  const theme = POSTER_THEMES[themeKey] || POSTER_THEMES.carbon;
  const W = 1080;
  const H = 1920;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);
  addSubtleGrain(ctx, W, H);

  const pad = 80;
  const innerW = W - pad * 2;
  const displayFont = '"Syne", "Space Grotesk", -apple-system, BlinkMacSystemFont, sans-serif';
  const bodyFont = '"Space Grotesk", -apple-system, BlinkMacSystemFont, sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

  const isTeam = Boolean(wrapped.isTeam && wrapped.team);

  // Top header bar
  ctx.fillStyle = theme.muted;
  ctx.font = `600 24px ${monoFont}`;
  ctx.fillText(isTeam ? 'TÝMOVÝ WRAPPED' : 'INTERVALS WRAPPED', pad, 112);

  ctx.textAlign = 'right';
  ctx.fillText(wrapped.periodShort.toUpperCase(), W - pad, 112);
  ctx.textAlign = 'left';

  // Hairline divider
  ctx.fillStyle = theme.divider;
  ctx.fillRect(pad, 138, innerW, 2);

  // Athlete / Team name & Archetype headline
  ctx.fillStyle = theme.muted;
  ctx.font = `500 30px ${bodyFont}`;
  ctx.fillText(
    isTeam ? `${wrapped.athleteName}  •  ${wrapped.team.memberCount} členů` : wrapped.athleteName,
    pad,
    212
  );

  ctx.fillStyle = theme.fg;
  ctx.font = `800 66px ${displayFont}`;
  ctx.fillText(wrapped.archetype.title, pad, 290);

  ctx.fillStyle = theme.accent;
  ctx.font = `600 28px ${bodyFont}`;
  ctx.fillText(wrapped.archetype.subtitle, pad, 340);

  // Hero stat: Total Hours
  const heroY = 410;
  drawRoundedRect(ctx, pad, heroY, innerW, 270, 28);
  ctx.fillStyle = theme.surface;
  ctx.fill();

  ctx.fillStyle = theme.muted;
  ctx.font = `600 24px ${monoFont}`;
  ctx.fillText(isTeam ? 'SPOLEČNÝ ČAS V POHYBU' : 'CELKOVÝ ČAS V POHYBU', pad + 44, heroY + 62);

  ctx.fillStyle = theme.fg;
  ctx.font = `800 132px ${displayFont}`;
  ctx.fillText(`${fmtInt(wrapped.totals.hours)} h`, pad + 44, heroY + 196);

  ctx.fillStyle = theme.muted;
  ctx.font = `500 26px ${bodyFont}`;
  ctx.fillText(
    isTeam
      ? `${fmtInt(wrapped.totals.activities)} aktivit  •  průměr ${fmtDec1(wrapped.team.avgHoursPerMember)} h / člen`
      : `${fmtInt(wrapped.totals.activities)} aktivit  •  ${fmtInt(wrapped.totals.activeDays)} aktivních dnů (${wrapped.totals.activeDayPct} %)`,
    pad + 44,
    heroY + 242
  );

  // 2x2 Key Metrics Grid
  const gridY = heroY + 306;
  const gap = 24;
  const cardW = (innerW - gap) / 2;
  const cardH = 196;

  const showWaterCard =
    wrapped.isWaterFocused || (wrapped.water?.sessions > 0 && wrapped.totals.elevationM < 5000);

  const metrics = [
    showWaterCard
      ? {
          label: 'NA VODĚ (KAJAK)',
          value: `${fmtInt(wrapped.water.hours)} h`,
          sub: `${wrapped.water.sessions} tréninků (${wrapped.water.sharePct} % roku)`,
        }
      : {
          label: 'NASTOUPÁNO',
          value: `${fmtInt(wrapped.totals.elevationM)} m`,
          sub: `${fmtDec1(wrapped.equivalents.snezkaCount)}× na Sněžku`,
        },
    {
      label: 'VZDÁLENOST',
      value: `${fmtInt(wrapped.totals.distanceKm)} km`,
      sub:
        showWaterCard && wrapped.water.distanceKm >= 20
          ? `${fmtInt(wrapped.water.distanceKm)} km na vodě`
          : `${fmtDec1(wrapped.equivalents.marathons)} maratonů`,
    },
    {
      label: 'TRÉNINKOVÁ ZÁTĚŽ',
      value: `${fmtInt(wrapped.totals.load)} TSS`,
      sub: isTeam
        ? `${fmtInt(wrapped.equivalents.poloMatches)} zápasů kanoepola`
        : `Peak Fitness (CTL): ${wrapped.fitness.peakCtl}`,
    },
    isTeam
      ? {
          label: 'TAHOUN TÝMU',
          value: wrapped.team.awards.topHours?.name || '—',
          sub: `${fmtDec1(wrapped.team.awards.topHours?.hours || 0)} h (${wrapped.team.awards.topHours?.sharePct || 0} % týmu)`,
        }
      : {
          label: 'NEJDELŠÍ SÉRIE',
          value: `${wrapped.streaks.daily.length} dnů`,
          sub: `${wrapped.streaks.weekly} týdnů v kuse`,
        },
  ];

  metrics.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = pad + col * (cardW + gap);
    const y = gridY + row * (cardH + gap);

    drawRoundedRect(ctx, x, y, cardW, cardH, 24);
    ctx.fillStyle = theme.surface;
    ctx.fill();

    ctx.fillStyle = theme.muted;
    ctx.font = `600 20px ${monoFont}`;
    ctx.fillText(m.label, x + 32, y + 52);

    ctx.fillStyle = theme.fg;
    ctx.font = `800 54px ${displayFont}`;
    ctx.fillText(m.value, x + 32, y + 122);

    ctx.fillStyle = theme.muted;
    ctx.font = `500 22px ${bodyFont}`;
    ctx.fillText(m.sub, x + 32, y + 162);
  });

  // Top Sports Section
  const sportsY = gridY + cardH * 2 + gap + 58;
  ctx.fillStyle = theme.muted;
  ctx.font = `600 22px ${monoFont}`;
  ctx.fillText('HLAVNÍ DISCIPLÍNY', pad, sportsY);

  const topSports = wrapped.sports.slice(0, 4);
  const maxSportHours = topSports[0]?.hours || 1;
  topSports.forEach((sp, i) => {
    const rowY = sportsY + 46 + i * 74;
    ctx.fillStyle = theme.fg;
    ctx.font = `600 26px ${bodyFont}`;
    ctx.fillText(sp.label, pad, rowY);

    ctx.textAlign = 'right';
    ctx.fillStyle = theme.muted;
    ctx.font = `600 24px ${monoFont}`;
    ctx.fillText(`${fmtDec1(sp.hours)} h  (${sp.sharePct} %)`, W - pad, rowY);
    ctx.textAlign = 'left';

    // Track
    drawRoundedRect(ctx, pad, rowY + 14, innerW, 14, 7);
    ctx.fillStyle = theme.divider;
    ctx.fill();

    // Fill
    const fillW = Math.max(18, (sp.hours / maxSportHours) * innerW);
    drawRoundedRect(ctx, pad, rowY + 14, fillW, 14, 7);
    ctx.fillStyle = i === 0 ? theme.accent : theme.fg;
    ctx.fill();
  });

  // Monthly Rhythm Mini Chart
  const chartY = sportsY + 370;
  ctx.fillStyle = theme.muted;
  ctx.font = `600 22px ${monoFont}`;
  ctx.fillText('MĚSÍČNÍ RYTMUS (HODINY)', pad, chartY);

  const months = wrapped.months;
  const maxM = Math.max(...months.map((m) => m.hours), 1);
  const chartH = 140;
  const barGap = 14;
  const barW = (innerW - barGap * Math.max(0, months.length - 1)) / Math.max(1, months.length);

  months.forEach((m, idx) => {
    const bx = pad + idx * (barW + barGap);
    const bh = Math.max(10, (m.hours / maxM) * chartH);
    const by = chartY + 36 + (chartH - bh);
    const isPeak = wrapped.peakMonth && m.ym === wrapped.peakMonth.ym;

    drawRoundedRect(ctx, bx, by, barW, bh, 8);
    ctx.fillStyle = isPeak ? theme.accent : theme.fg;
    ctx.globalAlpha = isPeak ? 1 : 0.35;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.fillStyle = isPeak ? theme.fg : theme.muted;
    ctx.font = `600 18px ${monoFont}`;
    ctx.textAlign = 'center';
    ctx.fillText(m.short, bx + barW / 2, chartY + 36 + chartH + 28);
  });
  ctx.textAlign = 'left';

  // Footer
  ctx.fillStyle = theme.divider;
  ctx.fillRect(pad, H - 122, innerW, 2);

  ctx.fillStyle = theme.muted;
  ctx.font = `500 22px ${monoFont}`;
  ctx.fillText('vygenerováno z Intervals.icu dat', pad, H - 72);

  ctx.textAlign = 'right';
  ctx.fillStyle = theme.fg;
  ctx.font = `700 22px ${monoFont}`;
  ctx.fillText('intervals-wrapped', W - pad, H - 72);
  ctx.textAlign = 'left';

  return canvas;
}

export function downloadWrappedPoster(wrapped, themeKey = 'carbon') {
  const canvas = renderWrappedPosterCanvas(wrapped, themeKey);
  const safeName = (wrapped.athleteName || 'atlet')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-');
  const filename = `intervals-wrapped-${safeName}-${themeKey}.png`;

  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
