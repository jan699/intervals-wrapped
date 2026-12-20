import { formatFullDate, formatMetricValue } from './format.js';

function drawRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1) {
  drawRoundRect(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text || '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let cut = str;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function drawBrandMark(ctx, x, y, size) {
  fillRoundRect(ctx, x, y, size, size, size * 0.24, '#111827');
  ctx.save();
  ctx.translate(x, y);
  const s = size / 36;
  ctx.beginPath();
  ctx.moveTo(4 * s, 19 * s);
  ctx.quadraticCurveTo(18 * s, 11 * s, 32 * s, 19 * s);
  ctx.quadraticCurveTo(18 * s, 27 * s, 4 * s, 19 * s);
  ctx.closePath();
  ctx.fillStyle = 'rgba(2, 132, 199, 0.28)';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2 * s;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(18 * s, 19 * s, 3.4 * s, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(12 * s, 8 * s);
  ctx.lineTo(24 * s, 30 * s);
  ctx.strokeStyle = '#EA580C';
  ctx.lineWidth = 2.6 * s;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

/**
 * Generates a crisp 1080×1350 PNG share card for WhatsApp / Messenger / team chat.
 */
export async function generateShareCard(snapshot, { mode = 'standings' } = {}) {
  if (!snapshot) {
    throw new Error('Nejsou načtena data pro vytvoření karty.');
  }

  if (document.fonts && document.fonts.ready) {
    try {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 400))]);
    } catch {
      // ignore font loading timeout
    }
  }

  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const accent = snapshot.config?.layerMeta?.accent || '#15803D';
  const layerLabel = snapshot.config?.layerMeta?.label || 'Celkový závod';
  const periodLabel = snapshot.config?.periodLabel || '30 dní';
  const metric = snapshot.config?.metric || 'load';
  const metricLabel = snapshot.config?.metricMeta?.label || 'Zátěž (TSS)';
  const standings = Array.isArray(snapshot.standings) ? snapshot.standings : [];
  const totals = snapshot.teamTotals || { load: 0, time: 0, distance: 0, sessions: 0 };

  // Page backdrop
  ctx.fillStyle = '#EEF1F5';
  ctx.fillRect(0, 0, W, H);

  // Main editorial card
  const cardX = 48;
  const cardY = 48;
  const cardW = W - 96;
  const cardH = H - 96;
  fillRoundRect(ctx, cardX, cardY, cardW, cardH, 32, '#FFFFFF', '#D8DEE7', 2);

  // Top sport accent bar (clipped cleanly to card top)
  ctx.save();
  drawRoundRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(cardX, cardY, cardW, 14);
  ctx.restore();

  // Header brand + room name
  const padX = cardX + 52;
  const innerW = cardW - 104;
  drawBrandMark(ctx, padX, cardY + 52, 64);

  ctx.fillStyle = '#6B7280';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText('INTERVALS ARENA · VÝSLEDKY TÝMU', padX + 82, cardY + 54);

  ctx.fillStyle = '#111827';
  ctx.font = '800 48px "Barlow", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, snapshot.room?.name || 'Tým', innerW - 90), padX + 82, cardY + 82);

  // Sport + Period + Metric badges row
  const pillY = cardY + 154;
  let pillX = padX;
  const drawPill = (text, bg, fg, border = null) => {
    ctx.font = '700 21px "Plus Jakarta Sans", system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 34;
    fillRoundRect(ctx, pillX, pillY, pw, 42, 12, bg, border, 1.5);
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, pillX + 17, pillY + 21);
    pillX += pw + 12;
  };
  drawPill(layerLabel.toUpperCase(), accent, '#FFFFFF');
  drawPill(periodLabel, '#F3F4F6', '#111827', '#D1D5DB');
  drawPill(metricLabel, '#F3F4F6', '#4B5563', '#E5E7EB');

  // 3 KPI boxes
  const kpiY = cardY + 224;
  const kpiGap = 18;
  const kpiW = (innerW - kpiGap * 2) / 3;
  const kpiH = 114;
  const kpis = [
    { label: 'TÝMOVÝ LOAD', val: `${Math.round(totals.load)} TSS`, color: accent },
    { label: 'ODTRÉNOVÁNO', val: `${totals.time} h`, color: '#111827' },
    { label: 'VZDÁLENOST', val: `${totals.distance} km`, color: '#111827' },
  ];
  kpis.forEach((k, i) => {
    const kx = padX + i * (kpiW + kpiGap);
    fillRoundRect(ctx, kx, kpiY, kpiW, kpiH, 18, '#F8F9FB', '#E2E6EC', 1.5);
    ctx.fillStyle = '#6B7280';
    ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(k.label, kx + 22, kpiY + 20);

    ctx.fillStyle = k.color;
    ctx.font = '700 34px "JetBrains Mono", monospace';
    ctx.fillText(k.val, kx + 22, kpiY + 52);
  });

  // Section header
  const listTitleY = kpiY + kpiH + 34;
  ctx.fillStyle = '#111827';
  ctx.font = '800 28px "Barlow", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(mode === 'summary' ? 'TOP 5 ZÁVODU' : 'AKTUÁLNÍ POŘADÍ', padX, listTitleY);

  ctx.fillStyle = '#6B7280';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${formatFullDate(snapshot.config?.oldest)} – ${formatFullDate(snapshot.config?.newest)}`,
    padX + innerW,
    listTitleY + 6
  );

  // Standings rows
  const maxRows = mode === 'summary' ? 5 : 8;
  const rows = standings.slice(0, maxRows);
  const leaderScore = Math.max(0.01, rows[0]?.score || 1);
  const rowStartY = listTitleY + 48;
  const rowH = mode === 'summary' ? 84 : 86;
  const rowGap = 12;

  if (rows.length === 0) {
    fillRoundRect(ctx, padX, rowStartY, innerW, 120, 18, '#F8F9FB', '#E2E6EC', 1.5);
    ctx.fillStyle = '#6B7280';
    ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('V místnosti zatím nejsou žádní hráči.', padX + innerW / 2, rowStartY + 60);
  } else {
    rows.forEach((p, idx) => {
      const ry = rowStartY + idx * (rowH + rowGap);
      const isTop1 = idx === 0;
      fillRoundRect(
        ctx,
        padX,
        ry,
        innerW,
        rowH,
        16,
        isTop1 ? '#FFFBEB' : '#F8F9FB',
        isTop1 ? '#FDE68A' : '#E2E6EC',
        1.5
      );

      // Rank badge
      const rankBg = idx === 0 ? '#F59E0B' : idx === 1 ? '#64748B' : idx === 2 ? '#B45309' : '#E5E7EB';
      const rankFg = idx < 3 ? '#FFFFFF' : '#374151';
      fillRoundRect(ctx, padX + 16, ry + 19, 48, 46, 11, rankBg);
      ctx.fillStyle = rankFg;
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`#${idx + 1}`, padX + 40, ry + 42);

      // Cap badge
      fillRoundRect(ctx, padX + 76, ry + 19, 46, 46, 12, p.color || '#0EA5E9');
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.fillText(String(p.capNumber || '1').slice(0, 2), padX + 99, ry + 42);

      // Name & meta
      const nameX = padX + 140;
      const scoreRightX = padX + innerW - 22;
      const scoreStr = formatMetricValue(p.score, metric);

      ctx.font = '700 26px "JetBrains Mono", monospace';
      const scoreW = ctx.measureText(scoreStr).width;
      const maxNameW = Math.max(160, scoreRightX - nameX - scoreW - 28);

      ctx.fillStyle = '#111827';
      ctx.font = '700 25px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(truncateText(ctx, p.name, maxNameW), nameX, ry + 14);

      // Progress bar under name
      const barY = ry + 54;
      const barW = Math.min(440, maxNameW + 40);
      const frac = Math.max(0.03, Math.min(1, (p.score || 0) / leaderScore));
      fillRoundRect(ctx, nameX, barY, barW, 11, 6, '#E2E6EC');
      fillRoundRect(ctx, nameX, barY, Math.max(14, barW * frac), 11, 6, p.color || accent);

      // Score right
      ctx.fillStyle = '#111827';
      ctx.font = '700 27px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(scoreStr, scoreRightX, ry + 14);

      // Sub meta right (CTL + streak)
      ctx.fillStyle = '#6B7280';
      ctx.font = '600 17px "JetBrains Mono", monospace';
      ctx.fillText(`CTL ${p.wellness?.ctl ?? 0} · Série ${p.streak || 0} d`, scoreRightX, ry + 50);
    });
  }

  // Summary highlights block (only in 'summary' mode)
  if (mode === 'summary') {
    const hiY = rowStartY + 5 * (rowH + rowGap) + 22;
    const hiH = 210;
    const hiGap = 16;
    const hiW = (innerW - hiGap * 2) / 3;

    const topBuddy = snapshot.stats?.trainingBuddies?.pairs?.[0] || null;
    const formRows = (snapshot.stats?.formStatus?.rows || []).filter((r) => r.zone !== 'nodata');
    const avgCtl =
      formRows.length > 0
        ? Math.round((formRows.reduce((a, r) => a + r.ctl, 0) / formRows.length) * 10) / 10
        : 0;
    const freshest =
      formRows.length > 0 ? [...formRows].sort((a, b) => b.tsb - a.tsb)[0] : null;
    const leader = standings[0] || null;

    const highlights = [
      {
        eyebrow: 'LÍDR OBDOBÍ',
        title: leader ? leader.name : '–',
        sub: leader ? `${formatMetricValue(leader.score, metric)} · Série ${leader.streak} d` : 'Žádná data',
        barColor: leader?.color || accent,
      },
      {
        eyebrow: 'NEROZLUČNÁ DVOJKA',
        title: topBuddy ? `${topBuddy.playerA.name} & ${topBuddy.playerB.name}` : 'Zatím bez shody',
        sub: topBuddy ? `${topBuddy.sharedCount}× spolu · ${topBuddy.sharedHours} h` : 'Zkus delší období',
        barColor: '#0284C7',
      },
      {
        eyebrow: 'FORMA TÝMU',
        title: avgCtl > 0 ? `Průměr CTL ${avgCtl}` : 'Bez wellness dat',
        sub: freshest ? `Nejsvěžejší: ${freshest.name} (${freshest.tsb > 0 ? '+' : ''}${freshest.tsb})` : 'Synchronizuj Intervals',
        barColor: '#15803D',
      },
    ];

    highlights.forEach((h, i) => {
      const hx = padX + i * (hiW + hiGap);
      fillRoundRect(ctx, hx, hiY, hiW, hiH, 18, '#F8F9FB', '#E2E6EC', 1.5);
      fillRoundRect(ctx, hx + 20, hiY + 20, 44, 6, 3, h.barColor);

      ctx.fillStyle = '#6B7280';
      ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(h.eyebrow, hx + 20, hiY + 42);

      ctx.fillStyle = '#111827';
      ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, h.title, hiW - 40), hx + 20, hiY + 76);

      ctx.fillStyle = '#4B5563';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText(truncateText(ctx, h.sub, hiW - 40), hx + 20, hiY + 126);
    });
  }

  // Footer
  const footY = cardY + cardH - 58;
  ctx.strokeStyle = '#E2E6EC';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, footY - 18);
  ctx.lineTo(padX + innerW, footY - 18);
  ctx.stroke();

  ctx.fillStyle = '#111827';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`MÍSTNOST ${snapshot.room?.code || 'ARENA'}`, padX, footY + 10);

  ctx.fillStyle = '#6B7280';
  ctx.font = '600 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Intervals Arena · by Suk', padX + innerW, footY + 10);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Export PNG selhal.'))), 'image/png');
  });
  const dataUrl = canvas.toDataURL('image/png');
  const safeCode = String(snapshot.room?.code || 'arena').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const dateStamp = snapshot.config?.newest || new Date().toISOString().slice(0, 10);
  const filename = `intervals-arena-${safeCode}-${mode}-${dateStamp}.png`;

  return { blob, dataUrl, filename };
}
