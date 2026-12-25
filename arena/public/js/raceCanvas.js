import { formatMetricValue } from './format.js';

/**
 * 60fps Daylight Pixel-Art HTML5 Canvas Race Renderer supporting 5 thematic sport layers:
 * - 'water'    : Daylight turquoise canoe polo pool with bobbing buoys, caustics & 4-frame kayaks
 * - 'cycling'  : Daylight criterium tarmac with scrolling verges, pennants & spoked pixel cyclists
 * - 'running'  : Brick-red athletics tartan track with finish tape & 4-frame pixel sprinters
 * - 'strength' : Bright athletic gym floor with rubber sled lanes & 4-frame prowler athletes
 * - 'all'      : Daylight Olympic stadium with cheering pixel stands, flags & multi-sport Grand Prix racers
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
    const nextLayer = layer || 'all';
    if (nextLayer !== this.layer) {
      this.particles = [];
    }
    this.layer = nextLayer;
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

      const speedFactor = 2.8 + p.progress * 3.2 + st.surge * 4.2;
      st.strokePhase += dt * speedFactor;
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.gravity) {
        pt.vy += pt.gravity * dt;
      }
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  spawnParticle(x, y, vx, vy, color, size = 3, maxLife = 0.48, gravity = 0) {
    if (this.particles.length > 140) return;
    this.particles.push({ x, y, vx, vy, color, size, life: maxLife, maxLife, gravity });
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

  drawPixelFlag(ctx, x, y, color, secondaryColor = '#ffffff', phase = 0) {
    const wave = Math.floor(this.clock * 6 + phase) % 3;
    // Flag pole
    this.pRect(ctx, x, y - 14, 2, 16, '#1e293b');
    this.pRect(ctx, x - 1, y - 15, 4, 2, '#f59e0b');
    // Fluttering cloth (3 segments)
    const seg1Y = y - 13;
    const seg2Y = y - 13 + (wave === 1 ? 1 : wave === 2 ? -1 : 0);
    const seg3Y = y - 13 + (wave === 2 ? 1 : wave === 0 ? -1 : 0);
    this.pRect(ctx, x + 2, seg1Y, 4, 6, color);
    this.pRect(ctx, x + 6, seg2Y, 4, 6, secondaryColor);
    this.pRect(ctx, x + 10, seg3Y, 3, 5, color);
  }

  drawLeaderCrown(ctx, x, y, u) {
    const bob = Math.floor(this.clock * 4) % 2 === 0 ? 0 : -1;
    const cy = y + bob;
    // Dark outline
    this.pRect(ctx, x - u * 2.5, cy - u * 1.5, u * 5, u * 2.5, '#111827');
    // Gold base & 3 pixel peaks
    this.pRect(ctx, x - u * 2, cy - u * 0.5, u * 4, u * 1, '#facc15');
    this.pRect(ctx, x - u * 2, cy - u * 1.5, u, u, '#facc15');
    this.pRect(ctx, x - u * 0.5, cy - u * 2, u, u * 1.5, '#fde047');
    this.pRect(ctx, x + u, cy - u * 1.5, u, u, '#facc15');
    // Ruby jewel dot
    this.pRect(ctx, x - u * 0.5, cy - u * 0.5, u, u * 0.7, '#ef4444');
  }

  render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const isCompact = w < 540;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);

    const padLeft = isCompact ? 38 : 88;
    const padRight = isCompact ? 26 : 108;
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
    } else if (this.layer === 'nordic') {
      this.drawNordicTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight);
    } else {
      this.drawAllRoundTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight);
    }

    // 2. Render crisp square pixel particles behind racers
    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha * 0.92;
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
      const isLeader = i === 0 && (p.currentValue ?? p.score ?? 0) > 0;

      this.hitBoxes.push({ id: p.id, x, y, r: isCompact ? 56 : 48, ry: Math.min(28, laneGap * 0.48) });

      // Pixel rank badge on left
      this.drawLeftRankLabel(ctx, isCompact ? 19 : padLeft - 46, y, i + 1, p.color, isSelected, isCompact);

      // Draw sport-specific pixel sprite
      const unit = isCompact ? 2 : 3;
      if (this.layer === 'water') {
        this.drawKayakRacer(ctx, x, y, p, st, isSelected || isHovered, unit, isLeader);
      } else if (this.layer === 'cycling') {
        this.drawCyclistRacer(ctx, x, y, p, st, isSelected || isHovered, unit, isLeader);
      } else if (this.layer === 'strength') {
        this.drawStrengthRacer(ctx, x, y, p, st, isSelected || isHovered, unit, isLeader);
      } else if (this.layer === 'running') {
        this.drawRunnerRacer(ctx, x, y, p, st, isSelected || isHovered, unit, isLeader);
      } else if (this.layer === 'nordic') {
        this.drawNordicRacer(ctx, x, y, p, st, isSelected || isHovered, unit, isLeader);
      } else {
        this.drawAllRoundRacer(ctx, x, y, p, st, isSelected || isHovered, unit, isLeader);
      }

      // Pixel-bordered name + score tag
      this.drawRacerTag(ctx, x, y, p, isSelected || isHovered, w, padLeft);
    }
  }

  /* ======================== DAYLIGHT PIXEL TRACKS ======================== */

  drawWaterTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    const s = this.pxSize;
    // Bright daylight pool deck with subtle tile joints
    this.pRect(ctx, 0, 0, w, h, '#e2e8f0');
    for (let x = 0; x < w; x += 28) {
      this.pRect(ctx, x, 0, 2, padTop - 10, '#cbd5e1');
      this.pRect(ctx, x, padTop + trackHeight + 10, 2, h, '#cbd5e1');
    }

    // Pool water body
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#38bdf8');

    // Subtle tiled pool floor bands
    const bandH = Math.max(18, Math.round(trackHeight / Math.max(4, this.players.length || 5)));
    for (let y = padTop - 10; y < padTop + trackHeight + 10; y += bandH * 2) {
      this.pRect(ctx, 0, y, w, bandH, '#2cb3f0');
    }

    // 2-layer animated pixel water caustics / shimmer
    const tickSlow = Math.floor(this.clock * 4);
    const tickFast = Math.floor(this.clock * 7);
    for (let row = 0; row < 12; row += 1) {
      const wy = this.snap(padTop + ((row + 0.5) / 12) * trackHeight);
      for (let col = 0; col < 14; col += 1) {
        const shift = ((tickSlow + row * 3) % 28) * s;
        const wx = this.snap(((col * 92 + row * 37 - shift) % (w + 60) + (w + 60)) % (w + 60) - 30);
        this.pRect(ctx, wx, wy, s * 4, s, '#7dd3fc');
        if ((col + row + tickFast) % 4 === 0) {
          this.pRect(ctx, wx + s, wy - s, s * 2, s, 'rgba(255, 255, 255, 0.55)');
        }
        this.pRect(ctx, wx + s * 6, wy + s, s * 2, s, '#0284c7');
      }
    }

    // Start pontoon line
    this.pRect(ctx, padLeft - 3, padTop - 6, 4, trackHeight + 12, 'rgba(255, 255, 255, 0.7)');

    // Floating red-and-white bobbing pixel lane buoys at top & bottom of pool
    const drawRope = (ry, phaseShift) => {
      this.pRect(ctx, 0, ry, w, 2, '#0369a1');
      for (let x = 0; x < w; x += 18) {
        const idx = Math.floor(x / 18);
        const isRed = idx % 2 === 0;
        const bob = Math.round(Math.sin(this.clock * 3.2 + idx * 0.65 + phaseShift));
        this.pRect(ctx, x, ry - 3 + bob, 14, 6, isRed ? '#ef4444' : '#ffffff');
        this.pRect(ctx, x + 2, ry - 2 + bob, 4, 2, isRed ? '#fca5a5' : '#e0f2fe');
        this.pRect(ctx, x, ry + 3 + bob, 14, 2, 'rgba(15, 23, 42, 0.18)');
      }
    };
    drawRope(padTop - 8, 0);
    drawRope(padTop + trackHeight + 8, 1.5);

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

    // Scrolling grass strips & pixel roadside bushes/trees for sense of speed
    const scrollFast = Math.floor(this.clock * 36);
    const stripeOffset = scrollFast % 48;
    for (let x = -stripeOffset; x < w + 48; x += 48) {
      this.pRect(ctx, x, 0, 24, padTop - 12, '#22c55e');
      this.pRect(ctx, x + 12, padTop + trackHeight + 12, 24, h, '#22c55e');
    }

    // Scrolling pixel bushes along bottom & top grass edge
    const bushOffset = Math.floor(this.clock * 28) % 96;
    for (let x = -bushOffset; x < w + 96; x += 96) {
      const bx = Math.round(x);
      // Top small bush (kept clear of header text)
      this.pRect(ctx, bx + 4, 4, 10, 6, '#15803d');
      this.pRect(ctx, bx + 6, 2, 6, 4, '#16a34a');
      // Bottom bush
      const by = Math.min(h - 10, padTop + trackHeight + 16);
      this.pRect(ctx, bx + 36, by, 12, 6, '#15803d');
      this.pRect(ctx, bx + 38, by - 2, 8, 4, '#16a34a');
    }

    // Clean daylight tarmac road
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#cbd5e1');
    this.pRect(ctx, 0, padTop - 4, w, trackHeight + 8, '#b8c4d4');

    // Scrolling subtle asphalt speckles
    const grainShift = Math.floor(this.clock * 44) % w;
    for (let i = 0; i < 48; i += 1) {
      const ax = this.snap(((i * 73 - grainShift) % w + w) % w);
      const ay = this.snap(padTop + ((i * 41) % Math.max(20, trackHeight)));
      this.pRect(ctx, ax, ay, 3, 2, i % 2 === 0 ? '#94a3b8' : '#e2e8f0');
    }

    // Orange-and-white pixel race curbs at top & bottom of tarmac
    const curbShift = Math.floor(this.clock * 24) % 40;
    for (let x = -curbShift; x < w + 40; x += 20) {
      const isOrange = Math.floor((x + curbShift) / 20) % 2 === 0;
      this.pRect(ctx, x, padTop - 12, 20, 6, isOrange ? '#ea580c' : '#ffffff');
      this.pRect(ctx, x, padTop + trackHeight + 6, 20, 6, isOrange ? '#ea580c' : '#ffffff');
    }

    // Scrolling white pixel center dashes
    const dashShift = Math.floor(this.clock * 48) % 36;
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
    this.drawPixelFlag(ctx, padLeft + trackWidth + 14, padTop - 8, '#ea580c', '#ffffff', 0);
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
      this.pRect(ctx, 0, ly, w, 2, 'rgba(255, 255, 255, 0.68)');
      // Starting block markers at START
      this.pRect(ctx, padLeft - 8, Math.round(ly + laneH * 0.5 - 3), 5, 6, '#e2e8f0');
      this.pRect(ctx, padLeft - 6, Math.round(ly + laneH * 0.5 - 2), 2, 4, '#334155');
    }
    this.pRect(ctx, 0, padTop + trackHeight, w, 2, 'rgba(255, 255, 255, 0.78)');

    // Subtle scrolling tartan grain
    const grainShift = Math.floor(this.clock * 16) % w;
    for (let i = 0; i < 45; i += 1) {
      const gx = this.snap(((i * 89 - grainShift) % w + w) % w);
      const gy = this.snap(padTop + ((i * 53) % Math.max(20, trackHeight)));
      this.pRect(ctx, gx, gy, 3, 2, i % 2 === 0 ? '#dc5c42' : '#9f331e');
    }

    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop; y < padTop + trackHeight; y += 12) {
        this.pRect(ctx, mx, y, 2, 6, 'rgba(255, 255, 255, 0.35)');
      }
    }

    // Animated waving white finish tape (PASKA) over finish line
    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 4, trackHeight + 8, 5);
    const tapeX = padLeft + trackWidth + 11;
    for (let y = padTop; y < padTop + trackHeight; y += 6) {
      const flutter = Math.round(Math.sin(this.clock * 8 + y * 0.12) * 1.5);
      this.pRect(ctx, tapeX + flutter, y, 3, 5, '#ffffff');
    }
    // Finish tape posts
    this.pRect(ctx, tapeX - 1, padTop - 10, 5, 8, '#111827');
    this.pRect(ctx, tapeX - 1, padTop + trackHeight + 2, 5, 8, '#111827');

    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'PASKA', '#ffffff', '#ffffff');
  }

  drawStrengthTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    // Bright gym hardwood border
    this.pRect(ctx, 0, 0, w, h, '#e7dec8');
    for (let x = 0; x < w; x += 36) {
      this.pRect(ctx, x, 0, 2, h, '#d6c7a9');
    }

    // Pixel bumper plates / kettlebell gym props on bottom hardwood strip
    const propY = Math.min(h - 10, padTop + trackHeight + 16);
    for (let x = padLeft; x < padLeft + trackWidth; x += 96) {
      this.pRect(ctx, x, propY, 8, 6, '#1e293b');
      this.pRect(ctx, x + 2, propY + 1, 4, 4, '#ef4444');
      this.pRect(ctx, x + 12, propY + 1, 6, 5, '#334155');
      this.pRect(ctx, x + 13, propY - 1, 4, 2, '#f59e0b');
    }

    // Modern athletic gym rubber sled turf with alternating subtle zone bands
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#334155');
    const zoneW = Math.max(24, Math.round(trackWidth / 8));
    for (let i = 0; i < 8; i += 2) {
      this.pRect(ctx, padLeft + i * zoneW, padTop - 8, zoneW, trackHeight + 16, '#2b3749');
    }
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
        this.pRect(ctx, mx, y, 2, 6, 'rgba(248, 250, 252, 0.25)');
      }
    }

    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 6, trackHeight + 12, 5);
    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'MAX', '#92400e', '#475569');
  }

  drawNordicTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    // Crisp daylight alpine snowbanks at top & bottom
    this.pRect(ctx, 0, 0, w, h, '#dbeafe');
    this.pRect(ctx, 0, 0, w, padTop - 10, '#e0f2fe');
    this.pRect(ctx, 0, padTop + trackHeight + 10, w, h, '#e0f2fe');

    // Scrolling snow-dusted pixel spruce trees along the top & bottom snowbanks
    const treeShift = Math.floor(this.clock * 14) % 88;
    const drawPine = (tx, ty) => {
      this.pRect(ctx, tx + 4, ty - 2, 2, 4, '#78350f');
      this.pRect(ctx, tx, ty - 6, 10, 4, '#0f766e');
      this.pRect(ctx, tx + 2, ty - 10, 6, 4, '#115e59');
      this.pRect(ctx, tx + 4, ty - 12, 2, 2, '#ffffff');
      this.pRect(ctx, tx + 1, ty - 7, 3, 1, '#f8fafc');
    };
    const bottomTreeY = Math.min(h - 4, padTop + trackHeight + 24);
    for (let x = -treeShift; x < w + 88; x += 88) {
      drawPine(Math.round(x + 14), 14);
      if (h - (padTop + trackHeight + 10) >= 14) {
        drawPine(Math.round(x + 52), bottomTreeY);
      }
    }

    // Bright groomed ski trail surface
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#f8fafc');
    this.pRect(ctx, 0, padTop - 12, w, 3, '#0891b2');
    this.pRect(ctx, 0, padTop + trackHeight + 9, w, 3, '#0891b2');

    // Parallel groomed classic ski tracks for each lane
    const laneCount = Math.max(4, this.players.length || 5);
    const laneH = trackHeight / laneCount;
    for (let i = 0; i < laneCount; i += 1) {
      const cy = Math.round(padTop + (i + 0.5) * laneH);
      if (i % 2 === 1) {
        this.pRect(ctx, 0, Math.round(padTop + i * laneH), w, Math.round(laneH), '#f1f5f9');
      }
      // Double parallel ski grooves
      this.pRect(ctx, 0, cy + 5, w, 1, '#bae6fd');
      this.pRect(ctx, 0, cy + 9, w, 1, '#bae6fd');
    }

    // Subtle animated falling pixel snowflakes
    for (let i = 0; i < 24; i += 1) {
      const fx = this.snap(((i * 67 - this.clock * (18 + (i % 3) * 8)) % w + w) % w);
      const fy = this.snap(((i * 43 + this.clock * (14 + (i % 4) * 5)) % h + h) % h);
      this.pRect(ctx, fx, fy, 2, 2, '#93c5fd');
    }

    // Start gate line
    this.pRect(ctx, padLeft - 2, padTop - 6, 3, trackHeight + 12, '#0891b2');

    // Distance split markers (25%, 50%, 75%)
    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop; y < padTop + trackHeight; y += 12) {
        this.pRect(ctx, mx, y, 2, 6, 'rgba(8, 145, 178, 0.28)');
      }
    }

    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 6, trackHeight + 12, 5);
    this.drawPixelFlag(ctx, padLeft + trackWidth + 13, padTop - 8, '#0891b2', '#ffffff', 0.4);
    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'CIL', '#0e7490', '#1e293b');
  }

  drawAllRoundTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    // Daylight Olympic stadium apron & grandstands
    this.pRect(ctx, 0, 0, w, h, '#e2e8f0');

    // Subtle stadium concrete tiers at top & bottom
    this.pRect(ctx, 0, 0, w, padTop - 12, '#cbd5e1');
    this.pRect(ctx, 0, 0, w, Math.max(10, padTop - 28), '#dbe4ee');
    this.pRect(ctx, 0, padTop + trackHeight + 10, w, h - (padTop + trackHeight + 10), '#cbd5e1');

    // Animated cheering pixel crowd in bottom stands (Mexican wave!)
    const crowdColors = ['#0284c7', '#ea580c', '#15803d', '#ef4444', '#f59e0b', '#ffffff', '#334155'];
    const crowdBaseY = padTop + trackHeight + 16;
    if (h - crowdBaseY >= 8) {
      for (let x = 10; x < w - 10; x += 10) {
        const idx = Math.floor(x / 10);
        const wave = Math.sin(this.clock * 4.5 - idx * 0.35) > 0.65 ? -2 : 0;
        const shirtColor = crowdColors[(idx * 7) % crowdColors.length];
        this.pRect(ctx, x, crowdBaseY + 3 + wave, 6, 4, shirtColor);
        this.pRect(ctx, x + 1, crowdBaseY + wave, 4, 3, '#fde68a');
      }
    }

    // Lush daylight stadium mowed turf stripes
    this.pRect(ctx, 0, padTop - 10, w, trackHeight + 20, '#22a06b');
    const stripeW = 48;
    for (let x = 0; x < w; x += stripeW * 2) {
      this.pRect(ctx, x, padTop - 10, stripeW, trackHeight + 20, '#1e9160');
    }

    // Subtle lane guide lines on stadium turf
    const laneCount = Math.max(3, this.players.length || 4);
    const laneH = trackHeight / laneCount;
    for (let i = 1; i < laneCount; i += 1) {
      const ly = Math.round(padTop + i * laneH);
      for (let x = padLeft; x < padLeft + trackWidth; x += 18) {
        this.pRect(ctx, x, ly, 8, 1, 'rgba(255, 255, 255, 0.24)');
      }
    }

    // Crisp white pixel perimeter chalk lines + stadium ad-board accent blocks
    this.pRect(ctx, 0, padTop - 11, w, 3, '#ffffff');
    this.pRect(ctx, 0, padTop + trackHeight + 8, w, 3, '#ffffff');

    // Start line chalk gate
    this.pRect(ctx, padLeft - 2, padTop - 8, 3, trackHeight + 16, 'rgba(255, 255, 255, 0.8)');

    // Distance split chalk lines (25%, 50%, 75%)
    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = this.snap(padLeft + frac * trackWidth);
      for (let y = padTop; y < padTop + trackHeight; y += 10) {
        this.pRect(ctx, mx, y, 2, 5, 'rgba(255, 255, 255, 0.48)');
      }
    }

    // Checkered finish line + fluttering stadium finish flags
    this.drawPixelFinishLine(ctx, padLeft + trackWidth, padTop - 8, trackHeight + 16, 5);
    this.drawPixelFlag(ctx, padLeft + trackWidth + 13, padTop - 8, '#15803d', '#ffffff', 0);
    if (h - (padTop + trackHeight + 10) >= 14) {
      this.drawPixelFlag(ctx, padLeft + trackWidth + 13, padTop + trackHeight + 22, '#f59e0b', '#111827', 1.4);
    }

    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'CIL', '#15803d', '#1e293b');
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

  drawLeftRankLabel(ctx, x, y, rank, color, isSelected, isCompact = false) {
    const bw = isCompact ? 24 : 32;
    const bh = isCompact ? 20 : 22;
    const bx = Math.round(x - bw / 2);
    const by = Math.round(y - bh / 2);
    const defaultFill =
      rank === 1 ? '#fef3c7' : rank === 2 ? '#f1f5f9' : rank === 3 ? '#ffedd5' : '#ffffff';
    const defaultText =
      rank === 1 ? '#b45309' : rank === 2 ? '#334155' : rank === 3 ? '#9a3412' : '#111827';
    // Hard pixel shadow
    this.pRect(ctx, bx + 2, by + 2, bw, bh, 'rgba(15, 23, 42, 0.24)');
    this.pRect(ctx, bx, by, bw, bh, isSelected ? color : defaultFill);
    // Pixel border
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = isCompact ? 1.5 : 2;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = isSelected ? '#ffffff' : defaultText;
    ctx.font = isCompact
      ? '700 9px "Silkscreen", "JetBrains Mono", monospace'
      : '700 10px "Silkscreen", "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isCompact ? String(rank) : `#${rank}`, x, y + 0.5);
  }

  /* ======================== PIXEL-ART RACER SPRITES ======================== */

  drawKayakRacer(ctx, x, y, player, st, highlighted, u, isLeader) {
    // 4-frame rowing cycle: 0=left catch, 1=left pull, 2=right catch, 3=right pull
    const frame = Math.floor(st.strokePhase * 2.2) % 4;
    const yawY = frame === 1 ? -1 : frame === 3 ? 1 : 0;
    const ky = y + yawY;

    // Animated pixel V-wake behind kayak + bow foam
    const wakeStep = Math.floor(this.clock * 10) % 3;
    this.pRect(ctx, x - u * 10 - wakeStep * u, ky - u * 2, u * 3, u, 'rgba(255,255,255,0.82)');
    this.pRect(ctx, x - u * 10 - wakeStep * u, ky + u * 1, u * 3, u, 'rgba(255,255,255,0.82)');
    this.pRect(ctx, x - u * 14 - wakeStep * u, ky - u * 3, u * 3, u, 'rgba(255,255,255,0.48)');
    this.pRect(ctx, x - u * 14 - wakeStep * u, ky + u * 2, u * 3, u, 'rgba(255,255,255,0.48)');
    // Bow foam tip
    this.pRect(ctx, x + u * 8, ky - u * 1, u * 1.5, u * 2, 'rgba(255,255,255,0.75)');

    // Water splash particles synced to pull frames (1 = top/left, 3 = bottom/right)
    if ((frame === 1 || frame === 3) && Math.random() < 0.32 + st.surge * 0.45) {
      const side = frame === 1 ? -1 : 1;
      this.spawnParticle(x - u * 1, ky + side * u * 5, -26 - st.surge * 18, side * 16, '#ffffff', u, 0.36);
      this.spawnParticle(x - u * 3, ky + side * u * 4, -18, side * 10, '#bae6fd', Math.max(2, u - 1), 0.32);
    }

    if (highlighted) {
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 9, ky - u * 5, u * 18, u * 10);
    }

    // Hard shadow under kayak
    this.pRect(ctx, x - u * 7 + 2, ky - u * 2 + 3, u * 14, u * 4, 'rgba(15, 23, 42, 0.22)');

    // Stepped pixel kayak hull with dark outline
    this.pRect(ctx, x - u * 8, ky - u * 1, u * 16, u * 2, '#111827');
    this.pRect(ctx, x - u * 7, ky - u * 2, u * 14, u * 4, '#111827');
    this.pRect(ctx, x - u * 6, ky - u * 3, u * 12, u * 6, '#111827');

    // Kayak color fill
    this.pRect(ctx, x - u * 7, ky - u * 1, u * 14, u * 2, player.color);
    this.pRect(ctx, x - u * 5, ky - u * 2, u * 10, u * 4, player.color);
    // Bumper tips
    this.pRect(ctx, x + u * 6, ky - u * 1, u * 2, u * 2, '#ffffff');
    this.pRect(ctx, x - u * 8, ky - u * 1, u * 1, u * 2, '#ffffff');

    // 4-frame smooth pixel double-bladed paddle
    const paddleOffsets = [
      { topX: u * 2, botX: -u * 1, dip: -1 }, // left catch
      { topX: -u * 2, botX: u * 2, dip: -1 }, // left pull
      { topX: -u * 1, botX: u * 2, dip: 1 },  // right catch
      { topX: u * 2, botX: -u * 2, dip: 1 },  // right pull
    ];
    const po = paddleOffsets[frame];
    // Shaft segments (stepped diagonal pixel line)
    this.pRect(ctx, x + po.topX, ky - u * 6, u, u * 4, '#1e293b');
    this.pRect(ctx, x, ky - u * 2, u, u * 4, '#1e293b');
    this.pRect(ctx, x + po.botX, ky + u * 2, u, u * 4, '#1e293b');
    // Orange paddle blades
    this.pRect(ctx, x + po.topX - u * 0.5, ky - u * 7, u * 2, u * 2, po.dip === -1 ? '#fb923c' : '#f97316');
    this.pRect(ctx, x + po.botX - u * 0.5, ky + u * 5, u * 2, u * 2, po.dip === 1 ? '#fb923c' : '#f97316');

    // Cockpit, shoulders & helmet
    this.pRect(ctx, x - u * 2, ky - u * 2, u * 4, u * 4, '#111827');
    this.pRect(ctx, x - u * 1, ky - u * 1, u * 3, u * 2, '#ffffff');

    if (isLeader) {
      this.drawLeaderCrown(ctx, x, ky - u * 6.5, Math.max(2, u - 0.5));
    }
  }

  drawCyclistRacer(ctx, x, y, player, st, highlighted, u, isLeader) {
    const pedalFrame = Math.floor(st.strokePhase * 3.2) % 4;
    const spokeFlip = Math.floor(this.clock * 16) % 2;
    const isSprinting = st.surge > 0.15;
    const torsoLift = isSprinting ? -u : 0;

    // Animated aero wind slipstream streaks
    const windShift = Math.floor(this.clock * 14) % 3;
    this.pRect(ctx, x - u * (11 + windShift), y - u * 2, u * 4, u * 0.8, isSprinting ? '#f59e0b' : 'rgba(255,255,255,0.75)');
    this.pRect(ctx, x - u * (9 + (windShift + 1) % 3), y + u * 1, u * 3, u * 0.8, 'rgba(255,255,255,0.55)');

    if (isSprinting && Math.random() < 0.35) {
      this.spawnParticle(x - u * 7, y + u * 2, -45, (Math.random() - 0.5) * 14, '#fb923c', u, 0.28);
    }

    if (highlighted) {
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 8, y - u * 7, u * 16, u * 12);
    }

    // Ground shadow
    this.pRect(ctx, x - u * 7, y + u * 3.5, u * 14, u * 1.5, 'rgba(15, 23, 42, 0.24)');

    // Side-view pixel spoked wheels (rear & front)
    const drawWheel = (wx, wy) => {
      this.pRect(ctx, wx - u * 2, wy - u * 2, u * 4, u * 4, '#111827');
      this.pRect(ctx, wx - u * 1, wy - u * 1, u * 2, u * 2, '#cbd5e1');
      // Rotating spoke pixels
      if (spokeFlip === 0) {
        this.pRect(ctx, wx - u * 1, wy, u * 2, u * 0.7, '#334155');
        this.pRect(ctx, wx, wy - u * 1, u * 0.7, u * 2, '#334155');
      } else {
        this.pRect(ctx, wx - u * 1, wy - u * 1, u * 0.8, u * 0.8, '#334155');
        this.pRect(ctx, wx + u * 0.2, wy + u * 0.2, u * 0.8, u * 0.8, '#334155');
      }
    };
    drawWheel(x - u * 4.5, y + u * 1.5);
    drawWheel(x + u * 4.5, y + u * 1.5);

    // Bike frame (crisp diagonal pixel tubes)
    this.pRect(ctx, x - u * 4, y + u * 0.5, u * 5, u, '#1e293b');
    this.pRect(ctx, x - u * 1, y - u * 1, u * 5, u, player.color);
    this.pRect(ctx, x + u * 3, y - u * 2, u, u * 3.5, '#1e293b');
    // Drop handlebars
    this.pRect(ctx, x + u * 3.5, y - u * 2.5, u * 2, u, '#111827');
    this.pRect(ctx, x + u * 4.5, y - u * 1.5, u, u * 1.5, '#111827');

    // 4-frame pedaling legs
    const legPose = [
      { dy: 0, dx: 0 },
      { dy: -u, dx: u * 0.5 },
      { dy: 0, dx: u },
      { dy: u * 0.5, dx: u * 0.5 },
    ][pedalFrame];
    this.pRect(ctx, x - u * 1.5 + legPose.dx, y + legPose.dy, u * 1.6, u * 2.5, '#111827');
    this.pRect(ctx, x - u * 1.5 + legPose.dx, y + u * 2 + legPose.dy, u * 2, u, '#ffffff');

    // Aero crouched rider torso in jersey color
    this.pRect(ctx, x - u * 3, y - u * 4.5 + torsoLift, u * 6, u * 3.5, '#111827');
    this.pRect(ctx, x - u * 2, y - u * 3.8 + torsoLift, u * 4.5, u * 2.2, player.color);
    // Rider arm reaching to handlebars
    this.pRect(ctx, x + u * 1.5, y - u * 2.8 + torsoLift, u * 2.5, u, '#fde68a');
    // Aero helmet & visor
    this.pRect(ctx, x + u * 1.5, y - u * 6 + torsoLift, u * 3.5, u * 2.5, '#111827');
    this.pRect(ctx, x + u * 2, y - u * 5.5 + torsoLift, u * 2.5, u * 1.5, '#ffffff');
    this.pRect(ctx, x + u * 4, y - u * 5 + torsoLift, u, u, '#0284c7');

    if (isLeader) {
      this.drawLeaderCrown(ctx, x + u * 2.5, y - u * 8 + torsoLift, Math.max(2, u - 0.5));
    }
  }

  drawRunnerRacer(ctx, x, y, player, st, highlighted, u, isLeader) {
    // 4-frame smooth sprint cycle: 0=extend, 1=drive, 2=opposite extend, 3=gather
    const frame = Math.floor(st.strokePhase * 2.8) % 4;
    const bounce = frame === 0 || frame === 2 ? -u : 0;

    if ((frame === 1 || frame === 3) && Math.random() < 0.28 + st.surge * 0.4) {
      this.spawnParticle(x - u * 3, y + u * 4, -22, -8, '#fde68a', u, 0.32, 22);
    }

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 6, y - u * 7, u * 12, u * 13);
    }

    // Ground shadow (shrinks slightly at apex of stride)
    const shadowW = bounce < 0 ? u * 5 : u * 6.5;
    this.pRect(ctx, x - shadowW * 0.5, y + u * 4, shadowW, u * 1.4, 'rgba(15, 23, 42, 0.28)');

    // 4-frame legs + running shoes
    if (frame === 0) {
      // Wide stride: back leg stretched, front knee high
      this.pRect(ctx, x - u * 4.5, y + u * 1.5 + bounce, u * 3, u * 1.8, '#111827');
      this.pRect(ctx, x - u * 5, y + u * 2.5 + bounce, u * 2, u * 1.2, '#ffffff');
      this.pRect(ctx, x + u * 1.5, y + u * 1.5 + bounce, u * 3, u * 1.8, '#111827');
      this.pRect(ctx, x + u * 3, y + u * 2 + bounce, u * 2, u * 1.3, '#facc15');
    } else if (frame === 1) {
      // Mid-stance drive
      this.pRect(ctx, x - u * 2, y + u * 2 + bounce, u * 2, u * 2.5, '#111827');
      this.pRect(ctx, x - u * 2, y + u * 3.5 + bounce, u * 2.5, u, '#ffffff');
      this.pRect(ctx, x + u * 0.5, y + u * 1.5 + bounce, u * 2, u * 2.5, '#334155');
    } else if (frame === 2) {
      // Opposite wide stride
      this.pRect(ctx, x - u * 4, y + u * 2 + bounce, u * 3, u * 1.8, '#334155');
      this.pRect(ctx, x - u * 4.5, y + u * 2.8 + bounce, u * 2, u * 1.2, '#facc15');
      this.pRect(ctx, x + u * 1.5, y + u * 1 + bounce, u * 3, u * 1.8, '#111827');
      this.pRect(ctx, x + u * 3, y + u * 1.8 + bounce, u * 2, u * 1.2, '#ffffff');
    } else {
      // Gather
      this.pRect(ctx, x - u * 1, y + u * 2 + bounce, u * 2, u * 2.5, '#111827');
      this.pRect(ctx, x + u * 0.5, y + u * 2.2 + bounce, u * 2, u * 2, '#334155');
    }

    // Back arm (pumping opposite to front leg)
    const armForward = frame === 0 || frame === 1;
    this.pRect(ctx, x + (armForward ? -u * 4 : u * 2), y - u * 1.5 + bounce, u * 2.5, u * 1.2, '#fde68a');

    // Torso singlet with crisp pixel outline & racing stripe
    this.pRect(ctx, x - u * 2.5, y - u * 3 + bounce, u * 5.5, u * 5.2, '#111827');
    this.pRect(ctx, x - u * 1.8, y - u * 2.2 + bounce, u * 4, u * 3.8, player.color);
    this.pRect(ctx, x - u * 1.8, y - u * 0.6 + bounce, u * 4, u * 0.9, '#ffffff');

    // Front pumping arm
    this.pRect(ctx, x + (armForward ? u * 2 : -u * 3.5), y - u * 1 + bounce, u * 2.6, u * 1.3, '#fde68a');

    // Head, headband & fluttering headband tail
    const tailWave = frame % 2 === 0 ? 0 : -1;
    this.pRect(ctx, x - u * 4, y - u * 5 + bounce + tailWave, u * 3, u, player.color);
    this.pRect(ctx, x - u * 1, y - u * 6 + bounce, u * 4, u * 3.2, '#111827');
    this.pRect(ctx, x, y - u * 5.2 + bounce, u * 2.5, u * 2.2, '#fde68a');
    this.pRect(ctx, x - u * 1, y - u * 5.5 + bounce, u * 4, u * 0.9, player.color);

    if (isLeader) {
      this.drawLeaderCrown(ctx, x + u, y - u * 8 + bounce, Math.max(2, u - 0.5));
    }
  }

  drawStrengthRacer(ctx, x, y, player, st, highlighted, u, isLeader) {
    // 4-frame heavy sled drive cycle
    const frame = Math.floor(st.strokePhase * 2.2) % 4;
    const driveX = frame === 1 ? u : frame === 2 ? u * 0.5 : 0;
    const plateWobble = frame === 1 ? -1 : frame === 3 ? 1 : 0;

    if ((frame === 1 || frame === 3) && Math.random() < 0.28 + st.surge * 0.45) {
      // Chalk & turf friction puffs behind heels & sled runners
      this.spawnParticle(x - u * 6, y + u * 3, -20, -10, '#f8fafc', u, 0.36, 12);
      this.spawnParticle(x + u * 2, y + u * 3.5, -16, -4, '#f59e0b', Math.max(2, u - 1), 0.26);
    }

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 8, y - u * 6, u * 16, u * 11);
    }

    // Ground shadow
    this.pRect(ctx, x - u * 6, y + u * 3.5, u * 13, u * 1.4, 'rgba(15, 23, 42, 0.32)');

    // Heavy prowler sled base & runners
    this.pRect(ctx, x + u * 1, y + u * 2.5, u * 6.5, u * 1.4, '#0f172a');
    this.pRect(ctx, x + u * 1, y - u * 3.5, u * 1.3, u * 6.5, '#cbd5e1'); // Push poles
    this.pRect(ctx, x + u * 2, y - u * 2.5, u * 5, u * 5.2, '#0f172a');
    this.pRect(ctx, x + u * 2.5, y - u * 1.8, u * 4, u * 3.8, '#64748b');

    // Wobbling Olympic bumper plates stacked on sled
    this.pRect(ctx, x + u * 3, y - u * 3.5 + plateWobble, u * 1.8, u * 6, '#ef4444');
    this.pRect(ctx, x + u * 5, y - u * 2.8 - plateWobble, u * 1.4, u * 4.8, '#f59e0b');
    this.pRect(ctx, x + u * 6.4, y - u * 2 + plateWobble, u * 0.9, u * 3.4, '#38bdf8');

    // Pushing athlete leaning forward into sled handles
    const ax = x - u * 4.5 + driveX;
    // Driving legs (alternating 4-frame push)
    if (frame === 0 || frame === 1) {
      this.pRect(ctx, ax - u * 2.5, y + u * 1.5, u * 2.5, u * 2, '#111827');
      this.pRect(ctx, ax + u * 0.5, y + u * 2, u * 2, u * 1.8, '#334155');
    } else {
      this.pRect(ctx, ax - u * 1, y + u * 2, u * 2, u * 1.8, '#334155');
      this.pRect(ctx, ax + u * 1, y + u * 1.5, u * 2.5, u * 2, '#111827');
    }
    // Leaning torso
    this.pRect(ctx, ax - u * 1.5, y - u * 3, u * 4.8, u * 4.8, '#111827');
    this.pRect(ctx, ax - u * 0.8, y - u * 2.2, u * 3.4, u * 3.4, player.color);
    // Arms locked onto sled push poles
    this.pRect(ctx, ax + u * 2.5, y - u * 2.2, x + u * 1.5 - (ax + u * 2.5), u * 1.2, '#fde68a');
    this.pRect(ctx, ax + u * 2.5, y - u * 0.4, x + u * 1.5 - (ax + u * 2.5), u * 1.2, '#e2e8f0');
    // Head
    this.pRect(ctx, ax + u * 1, y - u * 5.2, u * 3.2, u * 2.8, '#111827');
    this.pRect(ctx, ax + u * 1.6, y - u * 4.6, u * 2, u * 1.8, '#fde68a');

    // Surge exertion burst lines
    if (st.surge > 0.15) {
      this.pRect(ctx, ax - u * 3, y - u * 4.5, u * 2, u, '#facc15');
      this.pRect(ctx, ax - u * 4, y - u * 2, u * 2, u, '#facc15');
    }

    if (isLeader) {
      this.drawLeaderCrown(ctx, ax + u * 2.5, y - u * 7, Math.max(2, u - 0.5));
    }
  }

  drawNordicRacer(ctx, x, y, player, st, highlighted, u, isLeader) {
    // 4-frame diagonal-stride / double-pole cross-country ski cycle
    const frame = Math.floor(st.strokePhase * 2.4) % 4;
    const glideBob = frame === 1 || frame === 3 ? -u * 0.5 : 0;

    // Crisp snow spray particles kicked up on push frames
    if ((frame === 1 || frame === 3) && Math.random() < 0.34 + st.surge * 0.45) {
      this.spawnParticle(x - u * 5, y + u * 3.5, -24 - st.surge * 14, -10, '#ffffff', u, 0.36, 18);
      this.spawnParticle(x - u * 4, y + u * 3, -18, -6, '#bae6fd', Math.max(2, u - 1), 0.32, 16);
    }

    if (highlighted) {
      ctx.strokeStyle = '#0891b2';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 8, y - u * 7, u * 16, u * 13);
    }

    // Crisp blue-tinted snow shadow
    this.pRect(ctx, x - u * 7, y + u * 4, u * 14, u * 1.4, 'rgba(14, 116, 144, 0.22)');

    // Long pixel cross-country skis (alternating glide offset)
    const skiShift = frame === 0 ? u * 1.5 : frame === 2 ? -u * 1.5 : 0;
    // Back ski
    this.pRect(ctx, x - u * 6.5 - skiShift, y + u * 2.5, u * 13, u * 1.1, '#334155');
    this.pRect(ctx, x + u * 6 - skiShift, y + u * 1.8, u * 1.5, u * 1.1, '#334155');
    // Front ski (with curved tip)
    this.pRect(ctx, x - u * 6 + skiShift, y + u * 3.3, u * 13.5, u * 1.2, '#0f172a');
    this.pRect(ctx, x + u * 7 + skiShift, y + u * 2.4, u * 1.4, u * 1.2, '#0891b2');

    // Animated legs in ski boots
    this.pRect(ctx, x - u * 2.5 - skiShift * 0.5, y + u * 1 + glideBob, u * 2, u * 2, '#1e293b');
    this.pRect(ctx, x + u * 0.8 + skiShift * 0.5, y + u * 1.2 + glideBob, u * 2, u * 2.2, '#111827');

    // Ski pole pushing back (diagonal pixel shaft + snow basket)
    const poleAngle = frame === 0 || frame === 3 ? -u * 4.5 : -u * 2;
    this.pRect(ctx, x + u * 2 + poleAngle * 0.3, y - u * 0.5 + glideBob, u * 0.9, u * 1.6, '#475569');
    this.pRect(ctx, x + u * 0.5 + poleAngle * 0.6, y + u * 1 + glideBob, u * 0.9, u * 1.6, '#475569');
    this.pRect(ctx, x - u * 1 + poleAngle * 0.9, y + u * 2.5 + glideBob, u * 1.5, u, '#0891b2');

    // Forward-leaning winter racing suit / jacket
    this.pRect(ctx, x - u * 2.5, y - u * 3 + glideBob, u * 5.8, u * 4.6, '#111827');
    this.pRect(ctx, x - u * 1.8, y - u * 2.2 + glideBob, u * 4.4, u * 3.2, player.color);
    this.pRect(ctx, x - u * 1.8, y - u * 0.8 + glideBob, u * 4.4, u * 0.9, '#ffffff');

    // Front arm holding ski pole
    const armX = frame === 0 || frame === 3 ? x + u * 2.4 : x + u * 0.6;
    this.pRect(ctx, armX, y - u * 1.2 + glideBob, u * 2.2, u * 1.2, '#111827');

    // Head, ski goggles & winter beanie with pom-pom
    this.pRect(ctx, x - u * 0.5, y - u * 6 + glideBob, u * 4, u * 3.2, '#111827');
    this.pRect(ctx, x + u * 0.2, y - u * 5 + glideBob, u * 2.6, u * 2, '#fde68a');
    // Ski goggles
    this.pRect(ctx, x + u * 1.5, y - u * 5 + glideBob, u * 1.8, u, '#0284c7');
    // Beanie + bobbing pom-pom
    this.pRect(ctx, x - u * 0.5, y - u * 6.2 + glideBob, u * 4, u * 1.3, player.color);
    this.pRect(ctx, x - u * 1.6, y - u * 6.8 + glideBob + (frame % 2 === 0 ? 0 : -1), u * 1.4, u * 1.4, '#ffffff');

    if (isLeader) {
      this.drawLeaderCrown(ctx, x + u * 1.5, y - u * 8.4 + glideBob, Math.max(2, u - 0.5));
    }
  }

  drawAllRoundRacer(ctx, x, y, player, st, highlighted, u, isLeader) {
    const ls = player.layerStats || {};
    const activeColors = [];
    if ((ls.water?.load || 0) > 0) activeColors.push('#38bdf8');
    if ((ls.cycling?.load || 0) > 0) activeColors.push('#fb923c');
    if ((ls.strength?.load || 0) > 0) activeColors.push('#facc15');
    if ((ls.running?.load || 0) > 0) activeColors.push('#f87171');
    if ((ls.nordic?.load || 0) > 0) activeColors.push('#22d3ee');
    const trailPalette = activeColors.length > 0 ? activeColors : ['#ffffff', player.color];

    // 4-frame dynamic athletic stride + subtle bobbing
    const frame = Math.floor(st.strokePhase * 2.6) % 4;
    const bounce = frame === 0 || frame === 2 ? -u * 0.7 : 0;

    // Multi-sport pixel slipstream ribbon behind racer (reflects player's real sport mix!)
    const streamShift = Math.floor(this.clock * 12) % 4;
    for (let seg = 0; seg < 4; seg += 1) {
      const col = trailPalette[(seg + streamShift) % trailPalette.length];
      const segX = x - u * (7 + seg * 3.2);
      const segY = y - u * 0.5 + Math.round(Math.sin(this.clock * 9 + seg * 1.1) * u * 0.8);
      const segW = Math.max(u * 1.5, u * (3 - seg * 0.4));
      ctx.globalAlpha = 0.9 - seg * 0.18;
      this.pRect(ctx, segX, segY, segW, u * 1.4, col);
    }
    ctx.globalAlpha = 1;

    // Celebratory pixel sparkles / confetti for leader & on surge
    if (st.surge > 0.15 && Math.random() < 0.55) {
      const c = trailPalette[Math.floor(Math.random() * trailPalette.length)];
      this.spawnParticle(x - u * 3, y - u * 2, -28 - Math.random() * 20, -25 + Math.random() * 35, c, u, 0.45, 36);
    } else if (isLeader && Math.random() < 0.16) {
      const c = Math.random() < 0.5 ? '#fde047' : trailPalette[Math.floor(Math.random() * trailPalette.length)];
      this.spawnParticle(x - u * 2, y - u * 4, -18 - Math.random() * 14, -16 - Math.random() * 12, c, Math.max(2, u - 0.5), 0.5, 28);
    }

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - u * 7, y - u * 7, u * 14, u * 14);
    }

    // Crisp ground shadow
    this.pRect(ctx, x - u * 4, y + u * 3.5, u * 8, u * 1.4, 'rgba(15, 23, 42, 0.3)');

    // Fluttering club-colored champion cape/pennant behind athlete
    const capeWave = frame % 2 === 0 ? 0 : -u * 0.7;
    this.pRect(ctx, x - u * 6.5, y - u * 2.5 + bounce + capeWave, u * 4.5, u * 2.6, '#111827');
    this.pRect(ctx, x - u * 5.8, y - u * 1.9 + bounce + capeWave, u * 3.5, u * 1.5, isLeader ? '#facc15' : player.color);

    // 4-frame athletic running legs
    if (frame === 0) {
      this.pRect(ctx, x - u * 3.5, y + u * 1.5 + bounce, u * 2.5, u * 1.8, '#111827');
      this.pRect(ctx, x + u * 1.2, y + u * 1.2 + bounce, u * 2.8, u * 1.8, '#ffffff');
    } else if (frame === 1) {
      this.pRect(ctx, x - u * 1.5, y + u * 1.8 + bounce, u * 2, u * 2.2, '#111827');
      this.pRect(ctx, x + u * 0.5, y + u * 1.5 + bounce, u * 2, u * 2, '#ffffff');
    } else if (frame === 2) {
      this.pRect(ctx, x - u * 3, y + u * 1.8 + bounce, u * 2.5, u * 1.8, '#ffffff');
      this.pRect(ctx, x + u * 1.2, y + u * 1 + bounce, u * 2.8, u * 1.8, '#111827');
    } else {
      this.pRect(ctx, x - u * 1, y + u * 1.8 + bounce, u * 2, u * 2, '#ffffff');
      this.pRect(ctx, x + u * 0.8, y + u * 1.8 + bounce, u * 2, u * 2, '#111827');
    }

    // Grand Prix Athlete jersey body with crisp pixel outline
    this.pRect(ctx, x - u * 3, y - u * 3.2 + bounce, u * 6.5, u * 5.2, '#111827');
    this.pRect(ctx, x - u * 2.2, y - u * 2.5 + bounce, u * 5, u * 3.8, player.color);

    // Cap number clearly legible on jersey
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${u <= 2 ? 8 : 9}px "Silkscreen", "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.capNumber || '1', x + u * 0.3, y - u * 0.5 + bounce);

    // Pumping front arm
    const armX = frame === 0 || frame === 1 ? x + u * 2.6 : x - u * 2.5;
    this.pRect(ctx, armX, y - u * 1.2 + bounce, u * 2, u * 1.3, '#fde68a');

    // Head with white sport visor
    this.pRect(ctx, x - u * 1, y - u * 6.2 + bounce, u * 4.2, u * 3.2, '#111827');
    this.pRect(ctx, x - u * 0.3, y - u * 5.4 + bounce, u * 2.8, u * 2.1, '#fde68a');
    this.pRect(ctx, x + u * 0.5, y - u * 5.8 + bounce, u * 3, u * 0.9, '#ffffff');

    // Golden pixel crown floating above #1 overall leader
    if (isLeader) {
      this.drawLeaderCrown(ctx, x + u * 1, y - u * 8.2 + bounce, Math.max(2, u - 0.5));
    }

    // 5 crisp square pixel discipline pips underneath
    const pips = [
      { active: (ls.water?.load || 0) > 0, color: '#38bdf8', dx: -16 },
      { active: (ls.cycling?.load || 0) > 0, color: '#fb923c', dx: -8 },
      { active: (ls.strength?.load || 0) > 0, color: '#facc15', dx: 0 },
      { active: (ls.running?.load || 0) > 0, color: '#f87171', dx: 8 },
      { active: (ls.nordic?.load || 0) > 0, color: '#22d3ee', dx: 16 },
    ];
    for (const pip of pips) {
      this.pRect(ctx, x + pip.dx - 2, y + u * 5, 5, 5, '#111827');
      this.pRect(ctx, x + pip.dx - 1, y + u * 5 + 1, 3, 3, pip.active ? pip.color : 'rgba(255,255,255,0.28)');
    }
  }

  drawRacerTag(ctx, x, y, player, highlighted, canvasWidth, padLeft = 88) {
    const isCompact = canvasWidth < 540;
    const rawScoreText = formatMetricValue(player.currentValue ?? player.score, this.metric);
    const scoreText = isCompact
      ? rawScoreText.replace(/\s+(TSS|CTL)$/i, '')
      : rawScoreText;
    let shortName = player.name || '';
    if (isCompact) {
      const parts = shortName.trim().split(/\s+/);
      if (parts.length >= 2) {
        const first = parts[0].length > 8 ? `${parts[0].slice(0, 7)}…` : parts[0];
        shortName = `${first} ${parts[parts.length - 1][0]}.`;
      } else if (shortName.length > 9) {
        shortName = `${shortName.slice(0, 8)}…`;
      }
    }
    const sep = isCompact ? ' ' : '  ';
    const label = `${shortName}${sep}${scoreText}`;

    ctx.save();
    ctx.font = isCompact
      ? '700 10px "JetBrains Mono", monospace'
      : '700 11px "JetBrains Mono", monospace';
    const textW = ctx.measureText(label).width;
    const stripeW = 3;
    const padX = isCompact ? 6 : 7;
    const boxW = Math.round(textW + padX * 2 + stripeW);
    const boxH = isCompact ? 18 : 21;

    const placeRight = x + (isCompact ? 26 : 36) + boxW < canvasWidth - 6;
    let bx = placeRight ? x + (isCompact ? 24 : 32) : x - (isCompact ? 24 : 32) - boxW;
    bx = Math.round(Math.max(padLeft + 2, Math.min(canvasWidth - boxW - 6, bx)));
    const by = Math.round(y - boxH / 2);

    // Subtle shadow + semi-transparent tag + player color stripe
    this.pRect(ctx, bx + 2, by + 2, boxW, boxH, 'rgba(15, 23, 42, 0.2)');
    this.pRect(
      ctx,
      bx,
      by,
      boxW,
      boxH,
      highlighted ? '#111827' : 'rgba(255, 255, 255, 0.92)'
    );
    this.pRect(ctx, bx, by, stripeW, boxH, player.color);
    ctx.strokeStyle = highlighted ? player.color : 'rgba(17, 24, 39, 0.85)';
    ctx.lineWidth = isCompact ? 1.5 : 2;
    ctx.strokeRect(bx, by, boxW, boxH);

    // Name
    ctx.fillStyle = highlighted ? '#ffffff' : '#111827';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textStartX = bx + stripeW + padX - 1;
    ctx.fillText(shortName, textStartX, y + 0.5);

    // Score in bold accent
    const nameW = ctx.measureText(`${shortName}${sep}`).width;
    ctx.fillStyle = highlighted ? '#fde68a' : '#0f172a';
    ctx.fillText(scoreText, textStartX + nameW, y + 0.5);
    ctx.restore();
  }
}
