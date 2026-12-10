import { formatMetricValue } from './format.js';

/**
 * 60fps HTML5 Canvas Race Renderer supporting 4 thematic sport layers:
 * - 'water'    : Canoe Polo / Kayak sprint pitch with animated paddles, wakes & buoys
 * - 'cycling'  : Criterium tarmac road with drafting slipstreams & top-down cyclists
 * - 'strength' : Power-arena turf with weighted prowler sleds & chalk bursts
 * - 'all'      : Multi-sport Olympic stadium track with discipline pips
 */
export class RaceCanvas {
  constructor(canvas, { onSelectPlayer } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelectPlayer = onSelectPlayer || (() => {});

    this.layer = 'water';
    this.metric = 'load';
    this.players = [];
    this.selectedPlayerId = null;
    this.hoveredPlayerId = null;

    // Animated visual state per playerId
    this.visualState = new Map();
    this.hitBoxes = [];
    this.particles = [];
    this.clock = 0;
    this.lastTs = performance.now();
    this.rafId = null;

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
    const dynamicHeight = isCompact
      ? Math.max(300, Math.min(500, 82 + this.players.length * 46))
      : Math.max(380, Math.min(560, 96 + this.players.length * 52));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.width = width;
    this.height = dynamicHeight;
    this.canvas.style.height = `${dynamicHeight}px`;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(dynamicHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setScene({ layer, metric, players, selectedPlayerId, triggerSurgeIds = [] }) {
    const prevCount = this.players.length;
    this.layer = layer || 'water';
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
      } else {
        if (surgeSet.has(p.id) || (p.delta && p.delta > 0 && p.progress > existing.progress + 0.015)) {
          existing.surge = Math.min(1.2, existing.surge + 0.85);
        }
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

      const speedFactor = 2.6 + p.progress * 3.0 + st.surge * 3.8;
      st.strokePhase += dt * speedFactor;
    }

    // Update splash / spark particles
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

  spawnParticle(x, y, vx, vy, color, size = 2.5, maxLife = 0.55) {
    if (this.particles.length > 140) return;
    this.particles.push({ x, y, vx, vy, color, size, life: maxLife, maxLife });
  }

  render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const isCompact = w < 540;
    ctx.clearRect(0, 0, w, h);

    const padLeft = isCompact ? 48 : 86;
    const padRight = isCompact ? 34 : 104;
    const padTop = isCompact ? 38 : 50;
    const padBottom = isCompact ? 28 : 42;
    const trackWidth = Math.max(120, w - padLeft - padRight);
    const trackHeight = Math.max(160, h - padTop - padBottom);

    // 1. Draw layer-specific environment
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

    // 2. Render particles behind racers
    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha * 0.8;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Draw racers
    this.hitBoxes = [];
    const count = this.players.length;
    if (count === 0) return;

    const laneGap = trackHeight / Math.max(count, 1);

    for (let i = 0; i < count; i += 1) {
      const p = this.players[i];
      const st = this.visualState.get(p.id) || { progress: p.progress, laneIndex: i, strokePhase: 0, surge: 0 };

      const x = padLeft + st.progress * trackWidth;
      const y = padTop + (st.laneIndex + 0.5) * laneGap;
      const isSelected = p.id === this.selectedPlayerId;
      const isHovered = p.id === this.hoveredPlayerId;

      this.hitBoxes.push({ id: p.id, x, y, r: isCompact ? 56 : 46, ry: Math.min(28, laneGap * 0.48) });

      // Subtle lane guide
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + trackWidth, y);
      ctx.stroke();

      // Rank pill on left margin
      this.drawLeftRankLabel(ctx, isCompact ? 22 : padLeft - 46, y, i + 1, p.color, isSelected);

      // Draw sport-specific racer avatar (scaled slightly on narrow mobile screens)
      ctx.save();
      if (isCompact) {
        ctx.translate(x, y);
        ctx.scale(0.8, 0.8);
        ctx.translate(-x, -y);
      }
      if (this.layer === 'water') {
        this.drawKayakRacer(ctx, x, y, p, st, isSelected || isHovered);
      } else if (this.layer === 'cycling') {
        this.drawCyclistRacer(ctx, x, y, p, st, isSelected || isHovered);
      } else if (this.layer === 'strength') {
        this.drawStrengthRacer(ctx, x, y, p, st, isSelected || isHovered);
      } else if (this.layer === 'running') {
        this.drawRunnerRacer(ctx, x, y, p, st, isSelected || isHovered);
      } else {
        this.drawAllRoundRacer(ctx, x, y, p, st, isSelected || isHovered);
      }
      ctx.restore();

      // Name & score pill near racer
      this.drawRacerTag(ctx, x, y, p, isSelected || isHovered, w, padLeft);
    }
  }

  drawWaterTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight) {
    // Rich turquoise-to-deep-navy water gradient
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#06273f');
    grad.addColorStop(0.5, '#09395a');
    grad.addColorStop(1, '#06233a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Animated water ripples
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.09)';
    ctx.lineWidth = 1.5;
    for (let row = 0; row < 12; row += 1) {
      const baseY = padTop + (row / 11) * trackHeight;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 28) {
        const waveY = baseY + Math.sin(x * 0.018 - this.clock * 2.1 + row * 1.1) * 3.5;
        if (x === 0) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.stroke();
    }

    // Canoe Polo pitch markings (start, 25%, halfway, 75%, goal line)
    const markers = [
      { frac: 0, label: 'START' },
      { frac: 0.25, label: '25%' },
      { frac: 0.5, label: 'PŮLKA' },
      { frac: 0.75, label: '6m ZÓNA' },
      { frac: 1, label: 'BRÁNA / CÍL' },
    ];

    for (const m of markers) {
      const mx = padLeft + m.frac * trackWidth;
      ctx.save();
      ctx.strokeStyle = m.frac === 1 ? 'rgba(255, 90, 54, 0.8)' : 'rgba(224, 242, 254, 0.18)';
      ctx.lineWidth = m.frac === 1 ? 2.5 : 1;
      if (m.frac > 0 && m.frac < 1) ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(mx, padTop - 10);
      ctx.lineTo(mx, padTop + trackHeight + 10);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = m.frac === 1 ? '#fca5a5' : 'rgba(186, 230, 253, 0.65)';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(m.label, mx, padTop - 18);
    }

    // Floating Canoe Polo boundary buoys along top & bottom edges
    const buoyCount = Math.floor(trackWidth / 34);
    for (let i = 0; i <= buoyCount; i += 1) {
      const bx = padLeft + (i / buoyCount) * trackWidth;
      const bob = Math.sin(this.clock * 2.8 + i * 0.7) * 1.4;
      const isRed = i % 2 === 0;
      ctx.fillStyle = isRed ? '#ef4444' : '#f8fafc';
      ctx.beginPath();
      ctx.arc(bx, padTop - 8 + bob, 3.3, 0, Math.PI * 2);
      ctx.arc(bx, padTop + trackHeight + 8 - bob, 3.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mini Canoe Polo Goal Post indicator at right finish
    const gx = padLeft + trackWidth + 14;
    const gyCenter = padTop + trackHeight / 2;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(gx, gyCenter - 28, 12, 56);
  }

  drawCyclingTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight) {
    // Grass shoulders
    ctx.fillStyle = '#0c1f1a';
    ctx.fillRect(0, 0, w, h);

    // Asphalt road surface
    const roadGrad = ctx.createLinearGradient(0, padTop - 14, 0, padTop + trackHeight + 14);
    roadGrad.addColorStop(0, '#1e242c');
    roadGrad.addColorStop(0.5, '#252c36');
    roadGrad.addColorStop(1, '#1a2028');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(0, padTop - 12, w, trackHeight + 24);

    // Criterium red-white curbs on top & bottom
    const curbW = 24;
    const offset = (this.clock * 45) % (curbW * 2);
    for (let x = -curbW * 2; x < w + curbW; x += curbW) {
      const idx = Math.floor((x + offset) / curbW);
      ctx.fillStyle = idx % 2 === 0 ? '#ef4444' : '#f1f5f9';
      ctx.fillRect(x - (offset % curbW), padTop - 16, curbW, 4);
      ctx.fillRect(x - (offset % curbW), padTop + trackHeight + 12, curbW, 4);
    }

    // Moving dashed road lines
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.setLineDash([18, 22]);
    ctx.lineDashOffset = this.clock * 65;
    ctx.beginPath();
    ctx.moveTo(0, padTop + trackHeight * 0.5);
    ctx.lineTo(w, padTop + trackHeight * 0.5);
    ctx.stroke();
    ctx.restore();

    // Checkered finish line
    const fx = padLeft + trackWidth;
    const sq = 7;
    for (let y = padTop - 12; y < padTop + trackHeight + 12; y += sq) {
      const row = Math.floor(y / sq);
      ctx.fillStyle = row % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(fx - sq, y, sq, sq);
      ctx.fillStyle = row % 2 === 0 ? '#0f172a' : '#f8fafc';
      ctx.fillRect(fx, y, sq, sq);
    }

    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'CÍL PELOTONU', '#fdba74');
  }

  drawStrengthTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight) {
    // Dark athletic rubber / turf floor
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#13161b');
    grad.addColorStop(0.5, '#191d24');
    grad.addColorStop(1, '#14171d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Crisp yardage / sled-push turf lines
    const steps = 8;
    for (let i = 0; i <= steps; i += 1) {
      const lx = padLeft + (i / steps) * trackWidth;
      ctx.strokeStyle = i === steps ? 'rgba(245, 158, 11, 0.75)' : 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = i === steps ? 3 : 1;
      ctx.beginPath();
      ctx.moveTo(lx, padTop - 8);
      ctx.lineTo(lx, padTop + trackHeight + 8);
      ctx.stroke();
    }

    // Top & bottom gym boundary bars
    ctx.fillStyle = 'rgba(245, 158, 11, 0.35)';
    ctx.fillRect(padLeft, padTop - 12, trackWidth, 3);
    ctx.fillRect(padLeft, padTop + trackHeight + 9, trackWidth, 3);

    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'MAX SÍLA', '#fcd34d');
  }

  drawAllRoundTrack(ctx, w, h, padLeft, padRight, padTop, padBottom, trackWidth, trackHeight) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#0a1924');
    grad.addColorStop(0.5, '#0e2531');
    grad.addColorStop(1, '#091822');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle stadium floodlight arcs
    const glow = ctx.createRadialGradient(w * 0.82, h * 0.5, 10, w * 0.82, h * 0.5, w * 0.45);
    glow.addColorStop(0, 'rgba(16, 185, 129, 0.12)');
    glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Finish tape
    const fx = padLeft + trackWidth;
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, padTop - 10);
    ctx.lineTo(fx, padTop + trackHeight + 10);
    ctx.stroke();

    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'GRAND PRIX CÍL', '#6ee7b7');
  }

  drawRunningTrack(ctx, w, h, padLeft, _padRight, padTop, _padBottom, trackWidth, trackHeight) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#1f102c');
    grad.addColorStop(0.5, '#2b143b');
    grad.addColorStop(1, '#180c24');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Tartan athletics track lanes
    ctx.strokeStyle = 'rgba(216, 180, 254, 0.14)';
    ctx.lineWidth = 1.2;
    const laneCount = Math.max(4, this.players.length || 5);
    for (let i = 0; i <= laneCount; i += 1) {
      const ly = padTop + (i * trackHeight) / laneCount;
      ctx.beginPath();
      ctx.moveTo(padLeft - 14, ly);
      ctx.lineTo(padLeft + trackWidth + 14, ly);
      ctx.stroke();
    }

    // Distance split markers
    for (const frac of [0.25, 0.5, 0.75]) {
      const mx = padLeft + frac * trackWidth;
      ctx.strokeStyle = 'rgba(216, 180, 254, 0.16)';
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(mx, padTop - 8);
      ctx.lineTo(mx, padTop + trackHeight + 8);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Finish tape
    const fx = padLeft + trackWidth;
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, padTop - 10);
    ctx.lineTo(fx, padTop + trackHeight + 10);
    ctx.stroke();

    this.drawPercentHeaders(ctx, padLeft, padTop, trackWidth, 'CÍLOVÁ PÁSKA', '#d8b4fe');
  }

  drawPercentHeaders(ctx, padLeft, padTop, trackWidth, finishLabel, finishColor) {
    const labels = [
      { frac: 0, text: 'START' },
      { frac: 0.25, text: '25%' },
      { frac: 0.5, text: '50%' },
      { frac: 0.75, text: '75%' },
      { frac: 1, text: finishLabel },
    ];
    for (const item of labels) {
      const mx = padLeft + item.frac * trackWidth;
      ctx.fillStyle = item.frac === 1 ? finishColor : 'rgba(203, 213, 225, 0.55)';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(item.text, mx, padTop - 20);
    }
  }

  drawLeftRankLabel(ctx, x, y, rank, color, isSelected) {
    ctx.save();
    ctx.fillStyle = isSelected ? color : 'rgba(15, 29, 45, 0.9)';
    ctx.strokeStyle = isSelected ? '#ffffff' : 'rgba(148, 184, 218, 0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x - 16, y - 12, 32, 24, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isSelected ? '#04101a' : rank === 1 ? '#fbbf24' : '#e2e8f0';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${rank}`, x, y + 0.5);
    ctx.restore();
  }

  /**
   * Draws a top-down Canoe Polo kayak with animated double-bladed paddle,
   * V-shaped water wake, protective nose bumpers, and helmet cap number.
   */
  drawKayakRacer(ctx, x, y, player, st, highlighted) {
    ctx.save();
    ctx.translate(x, y);

    const sway = Math.sin(st.strokePhase) * 0.055;
    ctx.rotate(sway);

    // Water V-wake behind kayak
    const wakeLen = 34 + player.progress * 26 + st.surge * 22;
    const wakeGrad = ctx.createLinearGradient(-16, 0, -16 - wakeLen, 0);
    wakeGrad.addColorStop(0, 'rgba(186, 230, 253, 0.45)');
    wakeGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.strokeStyle = wakeGrad;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-18, -3);
    ctx.lineTo(-18 - wakeLen, -13 - st.surge * 4);
    ctx.moveTo(-18, 3);
    ctx.lineTo(-18 - wakeLen, 13 + st.surge * 4);
    ctx.stroke();

    // Occasional splash droplets
    if (Math.random() < 0.22 + st.surge * 0.45) {
      const side = Math.sin(st.strokePhase) > 0 ? 1 : -1;
      this.spawnParticle(
        x - 4,
        y + side * 14,
        -24 - Math.random() * 25,
        side * (8 + Math.random() * 14),
        'rgba(224, 242, 254, 0.85)',
        2.1,
        0.42
      );
    }

    // Selection halo
    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 15, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Kayak hull (canoe polo rounded bumper ends)
    ctx.fillStyle = player.color;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(28, 0);
    ctx.quadraticCurveTo(18, -10.5, -2, -10);
    ctx.quadraticCurveTo(-20, -9.5, -28, 0);
    ctx.quadraticCurveTo(-20, 9.5, -2, 10);
    ctx.quadraticCurveTo(18, 10.5, 28, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Polo protective bumper tips (black foam)
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(26.5, 0, 2.8, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-26.5, 0, 2.6, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.fill();

    // Spraydeck cockpit
    ctx.fillStyle = '#0b1622';
    ctx.beginPath();
    ctx.ellipse(-1, 0, 9.5, 6.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Animated double-bladed paddle
    const paddleAngle = Math.sin(st.strokePhase) * 0.58;
    ctx.save();
    ctx.translate(2, 0);
    ctx.rotate(paddleAngle);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(0, 20);
    ctx.stroke();

    // Paddle blades
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(0, -21, 3.2, 6, 0.15, 0, Math.PI * 2);
    ctx.ellipse(0, 21, 3.2, 6, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Paddler helmet + cap number
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 8.5px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.capNumber || '1', 0, 0.5);

    ctx.restore();
  }

  /**
   * Draws a top-down road cyclist with aero helmet, speed lines, and team jersey.
   */
  drawCyclistRacer(ctx, x, y, player, st, highlighted) {
    ctx.save();
    ctx.translate(x, y);

    const cadence = Math.sin(st.strokePhase * 1.4) * 1.2;

    // Speed slipstream lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-24, -7);
    ctx.lineTo(-42 - st.surge * 18, -7);
    ctx.moveTo(-24, 7);
    ctx.lineTo(-40 - st.surge * 18, 7);
    ctx.stroke();

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 30, 14, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Wheels
    ctx.fillStyle = '#090d12';
    ctx.fillRect(-22, -2.2, 13, 4.4);
    ctx.fillRect(10, -2.2, 13, 4.4);

    // Frame & handlebars
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(14, 0);
    ctx.moveTo(11, -8);
    ctx.lineTo(11, 8);
    ctx.stroke();

    // Rider torso / jersey
    ctx.fillStyle = player.color;
    ctx.beginPath();
    ctx.ellipse(-2, cadence * 0.35, 11, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Aero helmet
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(7, 0, 6.5, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#090d12';
    ctx.font = '700 8px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.capNumber || '1', -4, 0.5);

    ctx.restore();
  }

  /**
   * Draws a top-down strength athlete pushing a weighted prowler sled with bumper plates.
   */
  drawStrengthRacer(ctx, x, y, player, st, highlighted) {
    ctx.save();
    ctx.translate(x, y);

    const pushBob = Math.sin(st.strokePhase * 1.1) * 1.3;

    // Chalk puff particles
    if (Math.random() < 0.14 + st.surge * 0.3) {
      this.spawnParticle(
        x - 16,
        y + (Math.random() - 0.5) * 10,
        -18 - Math.random() * 14,
        (Math.random() - 0.5) * 10,
        'rgba(253, 224, 71, 0.65)',
        2.4,
        0.45
      );
    }

    if (highlighted) {
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-24, -15, 52, 30, 10);
      ctx.stroke();
    }

    // Sled runners
    ctx.fillStyle = '#475569';
    ctx.fillRect(2, -10, 22, 3);
    ctx.fillRect(2, 7, 22, 3);

    // Sled base plate
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.fillRect(5, -9, 16, 18);
    ctx.strokeRect(5, -9, 16, 18);

    // Stacked Olympic bumper plate (glows with player color)
    ctx.fillStyle = player.color;
    ctx.beginPath();
    ctx.arc(13, 0, 6.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(13, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Athlete pushing sled
    ctx.fillStyle = player.color;
    ctx.beginPath();
    ctx.ellipse(-9 + pushBob, 0, 8, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Arms reaching sled handles
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-4 + pushBob, -6);
    ctx.lineTo(6, -6);
    ctx.moveTo(-4 + pushBob, 6);
    ctx.lineTo(6, 6);
    ctx.stroke();

    ctx.fillStyle = '#08111b';
    ctx.font = '700 8.5px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.capNumber || '1', -9 + pushBob, 0.5);

    ctx.restore();
  }

  /**
   * Draws an all-round multi-sport racer pod with 3 mini discipline pips (Water/Cycling/Strength).
   */
  drawAllRoundRacer(ctx, x, y, player, st, highlighted) {
    ctx.save();
    ctx.translate(x, y);

    // Energy trail
    const trailLen = 36 + player.progress * 32 + st.surge * 20;
    const trailGrad = ctx.createLinearGradient(0, 0, -trailLen, 0);
    trailGrad.addColorStop(0, player.color);
    trailGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-trailLen, 0);
    ctx.stroke();

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 28, 15, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Sleek race hull
    ctx.fillStyle = player.color;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(24, 0);
    ctx.lineTo(8, -10);
    ctx.lineTo(-18, -8);
    ctx.lineTo(-22, 0);
    ctx.lineTo(-18, 8);
    ctx.lineTo(8, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cap number
    ctx.fillStyle = '#061019';
    ctx.font = '700 9.5px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.capNumber || '1', 2, 0.5);

    // 4 mini discipline pips underneath if player has activity in each layer
    const ls = player.layerStats || {};
    const pips = [
      { active: (ls.water?.load || 0) > 0, color: '#0EA5E9', dx: -13.5 },
      { active: (ls.cycling?.load || 0) > 0, color: '#FF5A36', dx: -4.5 },
      { active: (ls.strength?.load || 0) > 0, color: '#F59E0B', dx: 4.5 },
      { active: (ls.running?.load || 0) > 0, color: '#A855F7', dx: 13.5 },
    ];
    for (const pip of pips) {
      ctx.fillStyle = pip.active ? pip.color : 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(pip.dx, 15, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  drawRunnerRacer(ctx, x, y, player, st, highlighted) {
    ctx.save();
    ctx.translate(x, y);

    const stride = Math.sin(st.strokePhase * 1.45);
    const bounce = Math.abs(stride) * -2.2;
    ctx.translate(0, bounce);

    // Speed trail behind runner
    const trailLen = 28 + player.progress * 24 + st.surge * 18;
    const trailGrad = ctx.createLinearGradient(-8, 0, -8 - trailLen, 0);
    trailGrad.addColorStop(0, 'rgba(216, 180, 254, 0.5)');
    trailGrad.addColorStop(1, 'rgba(168, 85, 247, 0)');
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-10, -4);
    ctx.lineTo(-10 - trailLen, -4);
    ctx.moveTo(-12, 4);
    ctx.lineTo(-12 - trailLen * 0.75, 4);
    ctx.stroke();

    if (Math.random() < 0.16 + st.surge * 0.35) {
      this.spawnParticle(
        x - 10,
        y + 8,
        -22 - Math.random() * 18,
        (Math.random() - 0.5) * 10,
        'rgba(216, 180, 254, 0.7)',
        1.8,
        0.35
      );
    }

    if (highlighted) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Animated running stride legs
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2, 4);
    ctx.lineTo(-2 + stride * 11, 13);
    ctx.moveTo(-2, 4);
    ctx.lineTo(-2 - stride * 11, 13);
    ctx.stroke();

    // Animated arms
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(2, -1);
    ctx.lineTo(2 - stride * 9, 4);
    ctx.moveTo(2, -1);
    ctx.lineTo(2 + stride * 9, -5);
    ctx.stroke();

    // Torso / jersey badge
    ctx.fillStyle = player.color;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(1, 0, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cap / bib number
    ctx.fillStyle = '#061019';
    ctx.font = '700 9.5px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.capNumber || '1', 1, 0.5);

    ctx.restore();
  }

  drawRacerTag(ctx, x, y, player, highlighted, canvasWidth, padLeft = 86) {
    const isCompact = canvasWidth < 540;
    const scoreText = formatMetricValue(player.currentValue ?? player.score, this.metric);
    const shortName = isCompact
      ? String(player.name || '').split(' ')[0].slice(0, 11)
      : player.name;
    const label = `${shortName} · ${scoreText}`;

    ctx.save();
    ctx.font = `${highlighted ? '700' : '600'} ${isCompact ? '10.5px' : '11.5px'} "Inter", sans-serif`;
    const textW = ctx.measureText(label).width;
    const pillW = textW + (isCompact ? 10 : 14);
    const pillH = isCompact ? 18 : 20;
    const offset = isCompact ? 24 : 34;

    // Place label to the right unless near right edge, then place left of racer
    let lx = x + offset;
    const ly = y - pillH / 2;
    if (lx + pillW > canvasWidth - 8) {
      lx = Math.max(padLeft, x - pillW - offset);
    }

    ctx.fillStyle = highlighted ? 'rgba(8, 17, 27, 0.94)' : 'rgba(8, 17, 27, 0.76)';
    ctx.strokeStyle = highlighted ? player.color : 'rgba(148, 184, 218, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(lx, ly, pillW, pillH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f1f6fb';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + (isCompact ? 5 : 7), ly + pillH / 2 + 0.5);
    ctx.restore();
  }
}
