import { formatMetricValue } from './format.js';

/**
 * 60fps Daylight Pixel-Art HTML5 Canvas Race Renderer supporting 5 thematic sport layers:
 * - 'water'    : Daylight turquoise canoe polo pool with pixel buoys, waves & kayaks
 * - 'cycling'  : Daylight criterium tarmac road with grass verges, curbs & pixel cyclists
 * - 'running'  : Brick-red athletics tartan track with white lane lines & pixel sprinters
 * - 'strength' : Bright athletic gym floor with rubber sled lanes & pixel prowler athletes
 * - 'all'      : Daylight Olympic stadium turf with pixel grand-prix racers & discipline pips
 */
export class RaceCanvas {
  constructor(canvas, { onSelectPlayer } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelectPlayer = onSelectPlayer || (() => {});

    this.layer = 'all';
    this.metric = 'load';
    this.players = [];
    this.selectedPlayerId = null;
    this.hoveredPlayerId = null;

    this.visualState = new Map();
    this.hitBoxes = [];
    this.particles = [];
    this.clock = 0;
    this.lastTs = performance.now();
    this.rafId = null;
    this.pxSize = 3;

    this.bindEvents();
    this.resize();
    this.start();
  }

  bindEvents() {
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvas.parentElement || this.canvas);

    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = this.findHit(x, y);
      this.hoveredPlayerId = hit ? hit.id : null;
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    });

    this.canvas.addEventListener('mouseleave', () => {
      this.hoveredPlayerId = null;
    });

    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = this.findHit(x, y);
      if (hit) {
        this.onSelectPlayer(hit.id);
      }
    });
  }

  findHit(x, y) {
    for (let i = this.hitBoxes.length - 1; i >= 0; i -= 1) {
      const b = this.hitBoxes[i];
      if (x >= b.x - b.r && x <= b.x + b.r && y >= b.y - b.ry && y <= b.y + b.ry) {
        return b;
      }
    }
    return null;
  }

  resize() {
    const parent = this.canvas.parentElement;
    const width = Math.max(280, parent ? parent.clientWidth : 800);
    const isCompact = width < 540;
    this.pxSize = isCompact ? 2 : 3;

    const dynamicHeight = isCompact
      ? Math.max(300, Math.min(500, 82 + this.players.length * 46))
      : Math.max(380, Math.min(560, 96 + this.players.length * 54));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.width = width;
    this.height = dynamicHeight;
    this.canvas.style.height = `${dynamicHeight}px`;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(dynamicHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
  }

  setScene({ layer, metric, players, selectedPlayerId, triggerSurgeIds = [] }) {
    const prevCount = this.players.length;
    this.layer = layer || 'all';
    this.metric = metric || 'load';
    this.players = Array.isArray(players) ? players : [];
    this.selectedPlayerId = selectedPlayerId || null;

    if (prevCount !== this.players.length) {
      this.resize();
    }

    const surgeSet = new Set(triggerSurgeIds);
    for (let i = 0; i < this.players.length; i += 1) {
      const p = this.players[i];
      const existing = this.visualState.get(p.id);
      if (!existing) {
        this.visualState.set(p.id, {
          progress: p.progress,
          laneIndex: i,
          strokePhase: Math.random() * Math.PI * 2,
          surge: surgeSet.has(p.id) ? 1 : 0,
        });
      } else if (surgeSet.has(p.id) || (p.delta && p.delta > 0 && p.progress > existing.progress + 0.015)) {
        existing.surge = Math.min(1.2, existing.surge + 0.85);
      }
    }
  }

  start() {
    const loop = (ts) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.clock += dt;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  update(dt) {
    const smooth = 1 - Math.exp(-7.5 * dt);
    const laneSmooth = 1 - Math.exp(-6.0 * dt);

    for (let i = 0; i < this.players.length; i += 1) {
      const p = this.players[i];
      let st = this.visualState.get(p.id);
      if (!st) {
        st = { progress: p.progress, laneIndex: i, strokePhase: i * 0.9, surge: 0 };
        this.visualState.set(p.id, st);
      }

      st.progress += (p.progress - st.progress) * smooth;
      st.laneIndex += (i - st.laneIndex) * laneSmooth;
      st.surge = Math.max(0, st.surge - dt * 1.4);

      const speedFactor = 2.8 + p.progress * 3.0 + st.surge * 3.8;
      st.strokePhase += dt * speedFactor;
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  spawnParticle(x, y, vx, vy, color, size = 3, maxLife = 0.48) {
    if (this.particles.length > 130) return;
    this.particles.push({ x, y, vx, vy, color, size, life: maxLife, maxLife });
  }

  snap(v) {
    const s = this.pxSize;
    return Math.round(v / s) * s;
  }

  pRect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  drawPixelFinishLine(ctx, x, yTop, height, cell = 6) {
    const rx = Math.round(x);
    const rows = Math.ceil(height / cell);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111827' : '#ffffff';
        ctx.fillRect(rx + c * cell, Math.round(yTop + r * cell), cell, Math.min(cell, yTop + height - (yTop + r * cell)));
      }
    }
  }

  render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const isCompact = w < 540;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);

    const padLeft = isCompact ? 50 : 88;
    const padRight = isCompact ? 34 : 108;
    const padTop = isCompact ? 38 : 48;
    const padBottom = isCompact ? 26 : 36;
    const trackWidth = Math.max(120, w - padLeft - padRight);
    const trackHeight = Math.max(160, h - padTop - padBottom);

    // 1. Draw daylight pixel-art environment
    if (this.layer === 'water') {
      this.drawWaterTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight);
    } else if (this.layer === 'cycling') {
      this.drawCyclingTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight);
    } else if (this.layer === 'strength') {
      this.drawStrengthTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight);
    } else if (this.layer === 'running') {
      this.drawRunningTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight);
    } else {
      this.drawAllRoundTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight);
    }

    // 2. Render crisp square pixel particles behind racers
    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha * 0.9;
      ctx.fillStyle = pt.color;
      const sz = Math.max(2, Math.round(pt.size));
      ctx.fillRect(this.snap(pt.x), this.snap(pt.y), sz, sz);
    }
    ctx.globalAlpha = 1;

    // 3. Draw pixel racers
    this.hitBoxes = [];
    const count = this.players.length;
    if (count === 0) return;

    const laneGap = trackHeight / Math.max(count, 1);

    for (let i = 0; i < count; i += 1) {
      const p = this.players[i];
      const st = this.visualState.get(p.id) || { progress: p.progress, laneIndex: i, strokePhase: 0, surge: 0 };

      const x = this.snap(padLeft + st.progress * trackWidth);
      const y = this.snap(padTop + (st.laneIndex + 0.5) * laneGap);
      const isSelected = p.id === this.selectedPlayerId;
      const isHovered = p.id === this.hoveredPlayerId;

      this.hitBoxes.push({ id: p.id, x, y, r: isCompact ? 56 : 48, ry: Math.min(28, laneGap * 0.48) });

      // Pixel rank badge on left
      this.drawLeftRankLabel(ctx, isCompact ? 24 : padLeft - 46, y, i + 1, p.color, isSelected);

      // Draw sport-specific pixel sprite
      const unit = isCompact ? 2 : 3;
      if (this.layer === 'water') {
        this.drawKayakRacer(ctx, x, y, p, st, isSelected || isHovered, unit);
      } else if (this.layer === 'cycling') {
        this.drawCyclistRacer(ctx, x, y, p, st, isSelected || isHovered, unit);
      } else if (this.layer === 'strength') {
        this.drawStrengthRacer(ctx, x, y, p, st, isSelected || isHovered, unit);
      } else if (this.layer === 'running') {
        this.drawRunnerRacer(ctx, x, y, p, st, isSelected || isHovered, unit);
      } else {
        this.drawAllRoundRacer(ctx, x, y, p, st, isSelected || isHovered, unit);
      }

      // Pixel-bordered name + score tag
      this.drawRacerTag(ctx, x, y, p, isSelected || isHovered, w, padLeft);
    }
  }

  /* ======================== DAYLIGHT PIXEL TRACKS ======================== */

  drawWaterTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    const s = this.pxSize;
    // Bright daylight pool deck at top & bottom
    this.pRect(ctx, 0, 0, w, h, '#e2e8f0');
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#38bdf8');

    // Subtle tiled pool floor bands
    const bandH = Math.max(18, Math.round(trackHeight / Math.max(4, this.players.length || 5)));
    for (let y = padTop - 10; y < padTop + trackHeight + 10; y += bandH * 2) {
      this.pRect(ctx, 0, y, w, bandH, '#2cb3f0');
    }

    // Animated pixel water shimmer blocks
    const tick = Math.floor(this.clock * 4);
    for (let row = 0; row < 12; row += 1) {
      const wy = this.snap(padTop + ((row + 0.5) / 12) * trackHeight);
      for (let col = 0; col < 14; col += 1) {
        const shift = ((tick + row * 3) % 24) * s;
        const wx = this.snap(((col * 92 + row * 37 - shift) % (w + 60) + (w + 60)) % (w + 60) - 30);
        this.pRect(ctx, wx, wy, s * 4, s, '#7dd3fc');
        this.pRect(ctx, wx + s * 6, wy + s, s * 2, s, '#0284c7');
      }
    }

    // Floating red-and-white pixel lane ropes at top & bottom of pool
    const drawRope = (ry) => {
      for (let x = 0; x < w; x += 18) {
        const isRed = Math.floor(x / 18) % 2 === 0;
        this.pRect(ctx, x, ry - 3, 14, 6, isRed ? '#ef4444' : '#ffffff');
        this.pRect(ctx, x, ry + 3, 14, 2, 'rgba(15, 23, 42, 0.18)');
      }
    };
    drawRope(padTop - 8);
    drawRope(padTop + trackHeight + 8);

    // Distance pixel ticks (25%, 50%, 75%)
    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop; y < padTop + trackHeight; y += 12) {
        this.pRect(ctx, mx, y, 2, 6, 'rgba(255, 255, 255, 0.45)');
      }
    }

    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 4, trackHeight + 8, 5);
    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'CIL', '#0369a1', '#1e293b');
  }

  drawCyclingTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    // Daylight green grass verges
    this.pRect(ctx, 0, 0, w, h, '#4ade80');
    // Checkerboard grass texture pixels
    for (let x = 0; x < w; x += 24) {
      this.pRect(ctx, x, 4, 12, 6, '#22c55e');
      this.pRect(ctx, x + 12, h - 12, 12, 6, '#22c55e');
    }

    // Clean daylight tarmac road
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#cbd5e1');
    this.pRect(ctx, 0, padTop - 4, w, trackHeight + 8, '#b8c4d4');

    // Subtle pixel asphalt speckles
    for (let i = 0; i < 60; i += 1) {
      const ax = this.snap((i * 73) % w);
      const ay = this.snap(padTop + ((i * 41) % Math.max(20, trackHeight)));
      this.pRect(ctx, ax, ay, 3, 3, i % 2 === 0 ? '#94a3b8' : '#e2e8f0');
    }

    // Red-and-white pixel race curbs at top & bottom of tarmac
    for (let x = 0; x < w; x += 20) {
      const isRed = Math.floor(x / 20) % 2 === 0;
      this.pRect(ctx, x, padTop - 12, 20, 6, isRed ? '#ea580c' : '#ffffff');
      this.pRect(ctx, x, padTop + trackHeight + 6, 20, 6, isRed ? '#ea580c' : '#ffffff');
    }

    // Scrolling white pixel center dashes
    const dashShift = Math.floor(this.clock * 18) % 36;
    const midY = this.snap(padTop + trackHeight * 0.5);
    for (let x = -dashShift; x < w; x += 36) {
      this.pRect(ctx, x, midY - 2, 18, 4, '#ffffff');
    }

    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop; y < padTop + trackHeight; y += 12) {
        this.pRect(ctx, mx, y, 2, 6, 'rgba(30, 41, 59, 0.25)');
      }
    }

    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 6, trackHeight + 12, 5);
    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'CIL', '#c2410c', '#14532d');
  }

  drawRunningTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    // Daylight stadium grass border
    this.pRect(ctx, 0, 0, w, h, '#22c55e');
    for (let x = 0; x < w; x += 28) {
      this.pRect(ctx, x, 0, 14, padTop - 10, '#16a34a');
      this.pRect(ctx, x, padTop + trackHeight + 10, 14, h, '#16a34a');
    }

    // Brick-red tartan athletics surface
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#c84b31');

    // Alternating pixel tartan lanes & crisp white lane lines
    const laneCount = Math.max(4, this.players.length || 5);
    const laneH = trackHeight / laneCount;
    for (let i = 0; i < laneCount; i += 1) {
      const ly = Math.round(padTop + i * laneH);
      if (i % 2 === 1) {
        this.pRect(ctx, 0, ly, w, Math.round(laneH), '#b93f27');
      }
      this.pRect(ctx, 0, ly, w, 2, 'rgba(255, 255, 255, 0.65)');
    }
    this.pRect(ctx, 0, padTop + trackHeight, w, 2, 'rgba(255, 255, 255, 0.75)');

    // Subtle tartan grain pixels
    for (let i = 0; i < 55; i += 1) {
      const gx = this.snap((i * 89) % w);
      const gy = this.snap(padTop + ((i * 53) % Math.max(20, trackHeight)));
      this.pRect(ctx, gx, gy, 3, 2, i % 2 === 0 ? '#dc5c42' : '#9f331e');
    }

    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop; y < padTop + trackHeight; y += 12) {
        this.pRect(ctx, mx, y, 2, 6, 'rgba(255, 255, 255, 0.35)');
      }
    }

    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 4, trackHeight + 8, 5);
    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'PASKA', '#ffffff', '#ffffff');
  }

  drawStrengthTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    // Bright gym hardwood border
    this.pRect(ctx, 0, 0, w, h, '#e7dec8');
    for (let x = 0; x < w; x += 36) {
      this.pRect(ctx, x, 0, 2, h, '#d6c7a9');
    }

    // Modern athletic gym rubber sled turf
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#334155');
    this.pRect(ctx, 0, padTop - 12, w, 4, '#b45309');
    this.pRect(ctx, 0, padTop + trackHeight + 8, w, 4, '#b45309');

    // Pixel meter hash marks on gym sled turf
    for (let frac = 0; frac <= 1; frac += 0.125) {
      const mx = this.snap(padLeft + frac * trackWidth);
      this.pRect(ctx, mx, padTop - 6, 2, 6, '#f59e0b');
      this.pRect(ctx, mx, padTop + trackHeight, 2, 6, '#f59e0b');
    }

    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop + 4; y < padTop + trackHeight - 4; y += 14) {
        this.pRect(ctx, mx, y, 2, 6, 'rgba(248, 250, 252, 0.22)');
      }
    }

    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 6, trackHeight + 12, 5);
    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'MAX', '#92400e', '#475569');
  }

  drawAllRoundTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    // Bright daylight stadium concrete header & footer
    this.pRect(ctx, 0, 0, w, h, '#eef2f6');

    // Lush daylight stadium mowed turf stripes
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#22a06b');
    const stripeW = 48;
    for (let x = 0; x < w; x += stripeW * 2) {
      this.pRect(ctx, x, padTop - 10, stripeW, trackHeight + 20, '#1e9160');
    }

    // White pixel perimeter chalk lines
    this.pRect(ctx, 0, padTop - 10, w, 3, '#ffffff');
    this.pRect(ctx, 0, padTop + trackHeight + 7, w, 3, '#ffffff');

    // Distance split chalk lines
    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop; y < padTop + trackHeight; y += 10) {
        this.pRect(ctx, mx, y, 2, 5, 'rgba(255, 255, 255, 0.45)');
      }
    }

    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 8, trackHeight + 16, 5);
    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'CIL', '#15803d', '#334155');
  }

  drawPercentHeaders(ctx, padLeft, padTop, trackWidth, finishLabel, finishColor, textColor) {
    const labels = [
      { frac: 0, text: 'START' },
      { frac: 0.25, text: '25%' },
      { frac: 0.5, text: '50%' },
      { frac: 0.75, text: '75%' },
      { frac: 1, text: finishLabel },
    ];
    for (const item of labels) {
      const mx = Math.round(padLeft + item.frac * trackWidth);
      ctx.fillStyle = item.frac === 1 ? finishColor : textColor;
      ctx.font = '700 10px "Silkscreen", "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(item.text, mx, padTop - 18);
    }
  }

  drawLeftRankLabel(ctx, x, y, rank, color, isSelected) {
    const bx = Math.round(x - 16);
    const by = Math.round(y - 11);
    // Hard 2px pixel shadow
    this.pRect(ctx, bx + 2, by + 2, 32, 22, 'rgba(15, 23, 42, 0.28)');
    this.pRect(ctx, bx, by, 32, 22, isSelected ? color : '#ffffff');
    // Pixel border
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, 32, 22);

    ctx.fillStyle = isSelected ? '#ffffff' : rank === 1 ? '#b45309' : '#111827';
    ctx.font = '700 10px "Silkscreen", "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${rank}`, x, y + 0.5);
  }

  /* ======================== PIXEL-ART RACER SPRITES ======================== */

  drawKayakRacer(ctx, x, y, player, st, highlighted, u) {
    // Pixel V-wake behind kayak
    const wakeStep = Math.floor(this.clock * 8) % 2;
    this.pRect(ctx, x - u * 10, y - u * 2 - wakeStep * u, u * 3, u, 'rgba(255,255,255,0.75)');
    this.pRect(ctx, x - u * 10, y + u * 1 + wakeStep * u, u * 3, u, 'rgba(255,255,255,0.75)');
    this.pRect(ctx, x - u * 14, y - u * 3, u * 3, u, 'rgba(255,255,255,0.45)');
    this.pRect(ctx, x - u * 14, y + u * 2, u * 3, u, 'rgba(255,255,255,0.45)');

    if (Math.random() < 0.22 + st.surge * 0.4) {
      const side = Math.sin(st.strokePhase) > 0 ? 1 : -1;
      this.spawnParticle(x - u * 2, y + side * u * 4, -22, side * 12, '#ffffff', u, 0.35);
    }

    if (highlighted) {
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 9, y - u * 5, u * 18, u * 10);
    }

    // Hard shadow under kayak
    this.pRect(ctx, x - u * 7 + 2, y - u * 2 + 3, u * 14, u * 4, 'rgba(15, 23, 42, 0.22)');

    // Stepped pixel kayak hull with dark outline
    this.pRect(ctx, x - u * 8, y - u * 1, u * 16, u * 2, '#111827');
    this.pRect(ctx, x - u * 7, y - u * 2, u * 14, u * 4, '#111827');
    this.pRect(ctx, x - u * 6, y - u * 3, u * 12, u * 6, '#111827');

    // Kayak color fill
    this.pRect(ctx, x - u * 7, y - u * 1, u * 14, u * 2, player.color);
    this.pRect(ctx, x - u * 5, y - u * 2, u * 10, u * 4, player.color);
    // Bumper tips
    this.pRect(ctx, x + u * 6, y - u * 1, u * 2, u * 2, '#ffffff');
    this.pRect(ctx, x - u * 8, y - u * 1, u * 1, u * 2, '#ffffff');

    // Animated pixel double-bladed paddle
    const paddleSide = Math.sin(st.strokePhase) > 0 ? 1 : -1;
    const pxOff = paddleSide * u;
    this.pRect(ctx, x + pxOff, y - u * 6, u, u * 12, '#1e293b');
    this.pRect(ctx, x + pxOff - u * 0.5, y - u * 7, u * 2, u * 2, '#f97316');
    this.pRect(ctx, x + pxOff - u * 0.5, y + u * 5, u * 2, u * 2, '#f97316');

    // Cockpit & helmet
    this.pRect(ctx, x - u * 2, y - u * 2, u * 4, u * 4, '#111827');
    this.pRect(ctx, x - u * 1, y - u * 1, u * 3, u * 2, '#ffffff');
  }

  drawCyclistRacer(ctx, x, y, player, st, highlighted, u) {
    // Speed pixel streaks
    this.pRect(ctx, x - u * 12, y - u * 2, u * 4, u, 'rgba(255,255,255,0.65)');
    this.pRect(ctx, x - u * 10, y + u * 2, u * 3, u, 'rgba(255,255,255,0.45)');

    if (highlighted) {
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 8, y - u * 5, u * 16, u * 10);
    }

    // Shadow
    this.pRect(ctx, x - u * 7 + 2, y - u + 3, u * 14, u * 3, 'rgba(15, 23, 42, 0.2)');

    // Front & rear pixel tires
    this.pRect(ctx, x + u * 3, y - u * 1, u * 5, u * 2, '#111827');
    this.pRect(ctx, x - u * 8, y - u * 1, u * 5, u * 2, '#111827');
    // Handlebars
    this.pRect(ctx, x + u * 3, y - u * 4, u * 2, u * 8, '#334155');
    // Frame & rider jersey
    this.pRect(ctx, x - u * 4, y - u * 3, u * 7, u * 6, '#111827');
    this.pRect(ctx, x - u * 3, y - u * 2, u * 5, u * 4, player.color);
    // Rider helmet
    this.pRect(ctx, x + u * 1, y - u * 2, u * 3, u * 4, '#ffffff');
    this.pRect(ctx, x + u * 3, y - u * 1, u, u * 2, '#111827');
  }

  drawRunnerRacer(ctx, x, y, player, st, highlighted, u) {
    const step = Math.floor(st.strokePhase * 2.2) % 2;
    const bounce = step === 0 ? -u : 0;

    if (Math.random() < 0.16 + st.surge * 0.3) {
      this.spawnParticle(x - u * 4, y + u * 3, -18, 0, '#fde68a', u, 0.3);
    }

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 6, y - u * 6, u * 12, u * 12);
    }

    // Ground shadow
    this.pRect(ctx, x - u * 3, y + u * 4, u * 6, u * 1.5, 'rgba(15, 23, 42, 0.28)');

    // Animated pixel legs (2-frame sprint cycle)
    if (step === 0) {
      this.pRect(ctx, x - u * 4, y + u * 2 + bounce, u * 3, u * 2, '#111827');
      this.pRect(ctx, x + u * 2, y + u * 2 + bounce, u * 3, u * 2, '#ffffff');
    } else {
      this.pRect(ctx, x - u * 2, y + u * 2 + bounce, u * 2, u * 3, '#111827');
      this.pRect(ctx, x + u * 1, y + u * 1 + bounce, u * 2, u * 3, '#ffffff');
    }

    // Torso jersey with crisp pixel outline
    this.pRect(ctx, x - u * 3, y - u * 3 + bounce, u * 6, u * 6, '#111827');
    this.pRect(ctx, x - u * 2, y - u * 2 + bounce, u * 4, u * 4, player.color);
    // Head & headband
    this.pRect(ctx, x - u * 1, y - u * 6 + bounce, u * 4, u * 3, '#111827');
    this.pRect(ctx, x, y - u * 5 + bounce, u * 2, u * 2, '#fde68a');
  }

  drawStrengthRacer(ctx, x, y, player, st, highlighted, u) {
    const push = Math.floor(st.strokePhase * 1.6) % 2;

    if (Math.random() < 0.14 + st.surge * 0.3) {
      this.spawnParticle(x - u * 5, y + u * 2, -16, -6, '#f8fafc', u, 0.35);
    }

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 7, y - u * 5, u * 15, u * 10);
    }

    // Prowler sled + weight plates in front
    this.pRect(ctx, x + u * 1, y - u * 3, u * 6, u * 6, '#0f172a');
    this.pRect(ctx, x + u * 2, y - u * 2, u * 4, u * 4, '#94a3b8');
    this.pRect(ctx, x + u * 3, y - u * 3, u * 2, u * 6, '#ef4444');
    this.pRect(ctx, x + u * 5, y - u * 2, u, u * 4, '#f59e0b');

    // Pushing athlete behind sled
    const ax = x - u * 4 + push * u;
    this.pRect(ctx, ax - u * 2, y - u * 3, u * 5, u * 6, '#111827');
    this.pRect(ctx, ax - u, y - u * 2, u * 3, u * 4, player.color);
    this.pRect(ctx, ax + u * 2, y - u * 2, u * 3, u, '#e2e8f0');
    this.pRect(ctx, ax + u * 2, y + u, u * 3, u, '#e2e8f0');
  }

  drawAllRoundRacer(ctx, x, y, player, st, highlighted, u) {
    // Pixel speed trail
    const step = Math.floor(this.clock * 8) % 2;
    this.pRect(ctx, x - u * 10 - step * u, y - u, u * 3, u * 2, 'rgba(255,255,255,0.55)');
    this.pRect(ctx, x - u * 14, y - u * 0.5, u * 3, u, 'rgba(255,255,255,0.3)');

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 8, y - u * 5, u * 16, u * 11);
    }

    // Hard pixel drop shadow
    this.pRect(ctx, x - u * 6 + 2, y - u * 3 + 3, u * 12, u * 6, 'rgba(15, 23, 42, 0.28)');

    // Crisp stepped pixel racer badge/arrow
    this.pRect(ctx, x - u * 6, y - u * 3, u * 11, u * 6, '#111827');
    this.pRect(ctx, x + u * 5, y - u * 2, u * 2, u * 4, '#111827');
    this.pRect(ctx, x + u * 7, y - u * 1, u, u * 2, '#111827');

    this.pRect(ctx, x - u * 5, y - u * 2, u * 10, u * 4, player.color);
    this.pRect(ctx, x + u * 5, y - u * 1, u * 2, u * 2, player.color);

    // Cap number inside racer
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 9px "Silkscreen", "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.capNumber || '1', x, y + 0.5);

    // 4 crisp square pixel discipline pips underneath
    const ls = player.layerStats || {};
    const pips = [
      { active: (ls.water?.load || 0) > 0, color: '#0284C7', dx: -12 },
      { active: (ls.cycling?.load || 0) > 0, color: '#EA580C', dx: -4 },
      { active: (ls.strength?.load || 0) > 0, color: '#F59E0B', dx: 4 },
      { active: (ls.running?.load || 0) > 0, color: '#EF4444', dx: 12 },
    ];
    for (const pip of pips) {
      this.pRect(ctx, x + pip.dx - 2, y + u * 4, 5, 5, '#111827');
      this.pRect(ctx, x + pip.dx - 1, y + u * 4 + 1, 3, 3, pip.active ? pip.color : 'rgba(255,255,255,0.28)');
    }
  }

  drawRacerTag(ctx, x, y, player, highlighted, canvasWidth, padLeft = 88) {
    const isCompact = canvasWidth < 540;
    const scoreText = formatMetricValue(player.currentValue ?? player.score, this.metric);
    const shortName =
      isCompact && player.name.length > 10 ? `${player.name.slice(0, 9)}…` : player.name;
    const label = `${shortName}  ${scoreText}`;

    ctx.save();
    ctx.font = isCompact
      ? '700 10px "JetBrains Mono", monospace'
      : '700 11px "JetBrains Mono", monospace';
    const textW = ctx.measureText(label).width;
    const boxW = Math.round(textW + (isCompact ? 12 : 14));
    const boxH = isCompact ? 19 : 21;

    const placeRight = x + 36 + boxW < canvasWidth - 10;
    let bx = placeRight ? x + 32 : x - 32 - boxW;
    bx = Math.round(Math.max(padLeft + 2, Math.min(canvasWidth - boxW - 8, bx)));
    const by = Math.round(y - boxH / 2);

    // Hard 2px pixel shadow + crisp white pixel tag
    this.pRect(ctx, bx + 2, by + 2, boxW, boxH, 'rgba(15, 23, 42, 0.28)');
    this.pRect(ctx, bx, by, boxW, boxH, highlighted ? '#111827' : '#ffffff');
    ctx.strokeStyle = highlighted ? player.color : '#111827';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, boxW, boxH);

    // Name
    ctx.fillStyle = highlighted ? '#ffffff' : '#111827';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const padX = isCompact ? 6 : 7;
    ctx.fillText(shortName, bx + padX, y + 0.5);

    // Score in bold accent
    const nameW = ctx.measureText(`${shortName}  `).width;
    ctx.fillStyle = highlighted ? '#fde68a' : '#0f172a';
    ctx.fillText(scoreText, bx + padX + nameW, y + 0.5);
    ctx.restore();
  }
}
