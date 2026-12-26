import { escapeHtml, formatFullDate, formatShortDate } from './format.js';

const SPORT_META = {
  water: { label: 'Voda', color: '#0284C7' },
  cycling: { label: 'Kolo', color: '#EA580C' },
  strength: { label: 'Síla', color: '#B45309' },
  running: { label: 'Běh', color: '#C83E2B' },
  nordic: { label: 'Běžky', color: '#0891B2' },
  other: { label: 'Ostatní', color: '#64748B' },
};

const BASEMAPS = {
  'osm-light': {
    label: 'OSM Světlá (pro heatmapu)',
    requiresMapyKey: false,
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 19,
      className: 'osm-light-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    },
  },
  'osm-standard': {
    label: 'OpenStreetMap',
    requiresMapyKey: false,
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    },
  },
  'osm-topo': {
    label: 'OSM Turistická (OpenTopo)',
    requiresMapyKey: false,
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 17,
      subdomains: 'abc',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, SRTM | &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a>',
    },
  },
  'mapy-outdoor': {
    label: 'Mapy.com Turistická',
    requiresMapyKey: true,
    url: '/api/maptiles/mapy/outdoor/{z}/{x}/{y}',
    options: {
      maxZoom: 19,
      attribution: '&copy; <a href="https://mapy.com" target="_blank" rel="noopener">Seznam.cz, a.s.</a> a další | Mapy.com',
    },
  },
  'mapy-basic': {
    label: 'Mapy.com Základní',
    requiresMapyKey: true,
    url: '/api/maptiles/mapy/basic/{z}/{x}/{y}',
    options: {
      maxZoom: 19,
      attribution: '&copy; <a href="https://mapy.com" target="_blank" rel="noopener">Seznam.cz, a.s.</a> a další | Mapy.com',
    },
  },
  'mapy-winter': {
    label: 'Mapy.com Zimní',
    requiresMapyKey: true,
    url: '/api/maptiles/mapy/winter/{z}/{x}/{y}',
    options: {
      maxZoom: 19,
      attribution: '&copy; <a href="https://mapy.com" target="_blank" rel="noopener">Seznam.cz, a.s.</a> a další | Mapy.com',
    },
  },
  'mapy-aerial': {
    label: 'Mapy.com Letecká',
    requiresMapyKey: true,
    url: '/api/maptiles/mapy/aerial/{z}/{x}/{y}',
    options: {
      maxZoom: 19,
      attribution: '&copy; <a href="https://mapy.com" target="_blank" rel="noopener">Seznam.cz, a.s.</a> a další | Mapy.com',
    },
  },
};

function decodePolyline(str) {
  if (!str || typeof str !== 'string') return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  while (index < str.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < str.length);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < str.length);
    lon += result & 1 ? ~(result >> 1) : result >> 1;

    points.push([lat / 1e5, lon / 1e5]);
  }
  return points;
}

/**
 * Builds a 256-entry RGBA color lookup table for the glowing GPS density heatmap:
 * transparent -> sky blue -> cyan -> bright yellow -> orange -> crimson red.
 */
function buildHeatmapPalette() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, 'rgba(14, 165, 233, 0)');
  grad.addColorStop(0.18, 'rgba(2, 132, 199, 0.78)');
  grad.addColorStop(0.42, 'rgba(16, 185, 129, 0.88)');
  grad.addColorStop(0.66, 'rgba(250, 204, 21, 0.94)');
  grad.addColorStop(0.84, 'rgba(249, 115, 22, 0.97)');
  grad.addColorStop(1.0, 'rgba(220, 38, 38, 1)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}

const HEAT_PALETTE = buildHeatmapPalette();

function createTrackPopupHtml(track, decodedPts) {
  const sp = SPORT_META[track.layer] || SPORT_META.other;
  const mid = decodedPts[Math.floor(decodedPts.length / 2)] || decodedPts[0] || [50.08, 14.42];
  const mapyUrl = `https://mapy.com/fnc/v1/showmap?mapset=${
    track.layer === 'nordic' ? 'winter' : 'outdoor'
  }&center=${mid[1].toFixed(5)},${mid[0].toFixed(5)}&zoom=14&marker=true`;

  const metrics = [];
  if (track.distanceKm > 0) metrics.push(`${track.distanceKm} km`);
  if (track.movingMin > 0) metrics.push(`${track.movingMin} min`);
  if (track.load > 0) metrics.push(`${track.load} TSS`);

  return `
    <div class="map-popup">
      <div class="map-popup-head">
        <span class="map-popup-dot" style="background:${escapeHtml(track.playerColor)}"></span>
        <strong>${escapeHtml(track.playerName)}</strong>
        <span class="map-popup-sport" style="color:${sp.color}">${escapeHtml(sp.label)}</span>
      </div>
      <div class="map-popup-title">${escapeHtml(track.name)}</div>
      <div class="map-popup-meta">${escapeHtml(formatFullDate(track.date))}${
        metrics.length ? ` · ${escapeHtml(metrics.join(' · '))}` : ''
      }</div>
      <a href="${mapyUrl}" target="_blank" rel="noopener noreferrer" class="map-popup-link">
        Otevřít místo v Mapy.com →
      </a>
    </div>
  `;
}

export class GpsMapView {
  constructor(
    elements,
    {
      apiFetch,
      showToast,
      getRoomCode,
      getLayer,
      getPeriod,
      getDevicePlayer,
      getPlayerToken,
      getRoomAdminToken,
    } = {}
  ) {
    this.els = elements;
    this.apiFetch = apiFetch;
    this.showToast = showToast || (() => {});
    this.getRoomCode = getRoomCode || (() => 'DEMO-POLO');
    this.getLayer = getLayer || (() => 'all');
    this.getPeriod = getPeriod || (() => '30d');
    this.getDevicePlayer = getDevicePlayer || (() => null);
    this.getPlayerToken = getPlayerToken || (() => null);
    this.getRoomAdminToken = getRoomAdminToken || (() => null);

    this.map = null;
    this.tileLayer = null;
    this.routeLayerGroup = null;
    this.focusLayerGroup = null;
    this.heatCanvas = null;
    this.heatCtx = null;

    this.data = null;
    this.decodedTracks = [];
    this.renderMode = 'heat'; // 'heat' | 'players' | 'sports'
    this.basemapKey = 'osm-light';
    this.userPickedBasemap = false;
    this.hiddenPlayerIds = new Set();
    this.isSyncingGps = false;
    this.syncAbortRequested = false;
    this.syncProgress = null;
    this.hasFittedOnce = false;
    this.lastLoadedSignature = null;

    this.isFullscreen = false;
    this.historyEnabled = true;
    this.focusedTrackIndex = 0;
    this.focusedTrackId = null;
    this._scrollRaf = null;
    this._fitDebounceTimer = null;
    this._suppressScrollSync = false;
    this._boundFsKeydown = (e) => this.handleFullscreenKeydown(e);
    this._boundWindowResize = () => {
      if (this.isFullscreen) {
        this.updateHistorySpacers({ recenter: true });
        this.invalidateSize();
      }
    };

    this.bindControls();
  }

  bindControls() {
    if (this.els.mapModeBtns) {
      this.els.mapModeBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.renderMode = btn.dataset.mapMode || 'heat';
          this.els.mapModeBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
          this.renderTracks();
          if (this.isFullscreen && this.historyEnabled) {
            this.applyFocusedTrack(this.focusedTrackIndex, { fit: false });
          }
        });
      });
    }

    if (this.els.mapBasemapSelect) {
      this.els.mapBasemapSelect.addEventListener('change', () => {
        const chosen = this.els.mapBasemapSelect.value;
        if (BASEMAPS[chosen]) {
          this.userPickedBasemap = true;
          this.setBasemap(chosen);
        }
      });
    }

    if (this.els.mapFitBoundsBtn) {
      this.els.mapFitBoundsBtn.addEventListener('click', () => {
        this.fitToVisibleTracks();
      });
    }

    if (this.els.mapFullscreenBtn) {
      this.els.mapFullscreenBtn.addEventListener('click', () => {
        this.setFullscreen(true);
      });
    }

    if (this.els.mapExitFullscreenBtn) {
      this.els.mapExitFullscreenBtn.addEventListener('click', () => {
        this.setFullscreen(false);
      });
    }

    if (this.els.mapFsFitBtn) {
      this.els.mapFsFitBtn.addEventListener('click', () => {
        const visible = this.getVisibleTracks();
        if (this.isFullscreen && this.historyEnabled && visible[this.focusedTrackIndex]) {
          this.fitToTrack(visible[this.focusedTrackIndex]);
        } else {
          this.fitToVisibleTracks();
        }
      });
    }

    if (this.els.mapHistoryToggleBtn) {
      this.els.mapHistoryToggleBtn.addEventListener('click', () => {
        this.setHistoryEnabled(!this.historyEnabled);
      });
    }

    if (this.els.gpsHistoryCloseBtn) {
      this.els.gpsHistoryCloseBtn.addEventListener('click', () => {
        this.setHistoryEnabled(false);
      });
    }

    if (this.els.gpsHistoryPrevBtn) {
      this.els.gpsHistoryPrevBtn.addEventListener('click', () => {
        this.stepHistory(-1);
      });
    }

    if (this.els.gpsHistoryNextBtn) {
      this.els.gpsHistoryNextBtn.addEventListener('click', () => {
        this.stepHistory(1);
      });
    }

    if (this.els.gpsHistoryScroller) {
      this.els.gpsHistoryScroller.addEventListener('scroll', () => {
        this.onHistoryScroll();
      }, { passive: true });
    }

    if (this.els.mapSyncGpsBtn) {
      this.els.mapSyncGpsBtn.addEventListener('click', () => {
        if (this.isSyncingGps) {
          this.syncAbortRequested = true;
          this.renderHeaderAndControls();
        } else {
          this.syncMissingGps();
        }
      });
    }

    if (this.els.mapUploadGpxBtn && this.els.mapGpxFileInput) {
      this.els.mapUploadGpxBtn.addEventListener('click', () => {
        if (this.data?.isDemo) {
          this.showToast('Do ukázkové místnosti DEMO-POLO nelze nahrávat GPX. Založ si vlastní místnost.');
          return;
        }
        this.els.mapGpxFileInput.value = '';
        this.els.mapGpxFileInput.click();
      });

      this.els.mapGpxFileInput.addEventListener('change', async () => {
        const files = [...(this.els.mapGpxFileInput.files || [])];
        if (files.length === 0) return;
        await this.uploadGpxFiles(files);
      });
    }
  }

  ensureMapInitialized() {
    if (this.map) return true;
    const container = this.els.gpsMapCanvas;
    if (!container || typeof window.L === 'undefined') {
      return false;
    }

    const L = window.L;
    this.map = L.map(container, {
      center: [50.0875, 14.4213], // Prague / Czechia center default
      zoom: 11,
      zoomControl: true,
      preferCanvas: true,
    });

    this.routeLayerGroup = L.layerGroup().addTo(this.map);
    this.focusLayerGroup = L.layerGroup().addTo(this.map);

    // Create dedicated HTML5 Canvas overlay inside Leaflet's overlayPane for crisp 60fps heatmap rendering
    const overlayPane = this.map.getPanes().overlayPane;
    this.heatCanvas = document.createElement('canvas');
    this.heatCanvas.className = 'gps-heat-canvas leaflet-zoom-animated';
    this.heatCanvas.style.pointerEvents = 'none';
    overlayPane.appendChild(this.heatCanvas);
    this.heatCtx = this.heatCanvas.getContext('2d', { willReadFrequently: true });

    this.map.on('moveend zoomend resize', () => {
      if (this.renderMode === 'heat') {
        this.drawHeatCanvas();
      }
    });

    this.setBasemap(this.basemapKey);
    return true;
  }

  setBasemap(key) {
    const def = BASEMAPS[key] || BASEMAPS['osm-light'];
    if (def.requiresMapyKey && !this.data?.hasMapyApiKey) {
      this.showToast('Mapy.com vyžadují nastavení MAPY_API_KEY na serveru. Používám OpenStreetMap.');
      key = 'osm-light';
    }
    this.basemapKey = key;
    if (this.els.mapBasemapSelect) {
      this.els.mapBasemapSelect.value = key;
    }
    if (!this.map || typeof window.L === 'undefined') return;

    if (this.tileLayer) {
      this.map.removeLayer(this.tileLayer);
    }
    const activeDef = BASEMAPS[key];
    this.tileLayer = window.L.tileLayer(activeDef.url, activeDef.options).addTo(this.map);
  }

  invalidateSize() {
    if (!this.map) return;
    requestAnimationFrame(() => {
      this.map.invalidateSize();
      if (this.renderMode === 'heat') {
        this.drawHeatCanvas();
      }
    });
  }

  async load({ force = false, autoFit = false } = {}) {
    const roomCode = this.getRoomCode();
    const layer = this.getLayer();
    const period = this.getPeriod();
    const sig = `${roomCode}|${layer}|${period}`;
    if (!force && sig === this.lastLoadedSignature && this.data) {
      this.invalidateSize();
      return;
    }

    if (this.els.mapStatusText) {
      this.els.mapStatusText.textContent = 'Načítám GPS trasy…';
    }

    try {
      const qs = new URLSearchParams({ layer, period });
      const res = await this.apiFetch(`/api/rooms/${encodeURIComponent(roomCode)}/map?${qs.toString()}`);
      this.data = res;
      this.lastLoadedSignature = sig;

      // Decode polylines once per fetch
      this.decodedTracks = (res.tracks || [])
        .map((t) => ({
          ...t,
          points: decodePolyline(t.polyline),
        }))
        .filter((t) => t.points.length >= 2);

      // Sync basemap availability (enable/disable Mapy.com options)
      this.syncBasemapOptions(Boolean(res.hasMapyApiKey), layer);

      // Clean stale hidden player IDs
      const validIds = new Set((res.players || []).map((p) => p.id));
      for (const id of [...this.hiddenPlayerIds]) {
        if (!validIds.has(id)) this.hiddenPlayerIds.delete(id);
      }

      this.ensureMapInitialized();
      this.renderHeaderAndControls();
      this.renderPlayerChips();
      this.renderTracks();

      if (this.isFullscreen && this.historyEnabled) {
        this.renderHistoryList({ preserveSelection: true });
      } else if (autoFit || !this.hasFittedOnce) {
        this.fitToVisibleTracks();
        this.hasFittedOnce = true;
      }
      this.invalidateSize();
    } catch (err) {
      if (this.els.mapStatusText) {
        this.els.mapStatusText.textContent = err.message || 'Nepodařilo se načíst GPS mapu.';
      }
    }
  }

  syncBasemapOptions(hasMapyKey, layer) {
    const sel = this.els.mapBasemapSelect;
    if (sel) {
      for (const opt of sel.options) {
        const def = BASEMAPS[opt.value];
        if (!def) continue;
        opt.disabled = Boolean(def.requiresMapyKey && !hasMapyKey);
        opt.textContent =
          def.requiresMapyKey && !hasMapyKey ? `${def.label} (vyžaduje MAPY_API_KEY)` : def.label;
      }
    }

    if (this.els.mapyKeyHint) {
      this.els.mapyKeyHint.hidden = hasMapyKey;
    }

    if (!this.userPickedBasemap) {
      const preferred = hasMapyKey
        ? layer === 'nordic'
          ? 'mapy-winter'
          : 'mapy-outdoor'
        : 'osm-light';
      if (preferred !== this.basemapKey) {
        this.setBasemap(preferred);
      }
    }
  }

  renderHeaderAndControls() {
    if (!this.data) return;
    const visible = this.getVisibleTracks();
    const totalKm = Math.round(visible.reduce((sum, t) => sum + (t.distanceKm || 0), 0) * 10) / 10;

    if (this.els.gpsFsCount) {
      this.els.gpsFsCount.textContent = `${visible.length} GPS ${
        visible.length === 1 ? 'trasa' : visible.length <= 4 ? 'trasy' : 'tras'
      }`;
    }

    if (this.els.mapStatusText) {
      if (this.isSyncingGps && this.syncProgress) {
        const { done, total, found } = this.syncProgress;
        this.els.mapStatusText.textContent = `Stahuji GPS pro všechny hráče… ${done} / ${total} (${found} tras nalezeno)`;
      } else if (visible.length === 0) {
        this.els.mapStatusText.textContent =
          this.data.pendingGpsCount > 0
            ? `Zatím 0 zobrazených tras · ${this.data.pendingGpsCount} aktivit čeká na stažení GPS z Intervals.icu.`
            : 'V tomto období a sportu zatím nejsou žádné GPS trasy.';
      } else {
        this.els.mapStatusText.textContent = `${visible.length} GPS ${
          visible.length === 1 ? 'trasa' : visible.length <= 4 ? 'trasy' : 'tras'
        } · ${totalKm} km celkem`;
      }
    }

    if (this.els.mapSyncGpsBtn) {
      const pending = this.data.pendingGpsCount || 0;
      this.els.mapSyncGpsBtn.hidden = Boolean(this.data.isDemo) || (!this.isSyncingGps && pending <= 0);
      this.els.mapSyncGpsBtn.disabled = this.isSyncingGps && this.syncAbortRequested;
      if (this.isSyncingGps) {
        const prog = this.syncProgress ? ` (${this.syncProgress.done}/${this.syncProgress.total})` : '';
        this.els.mapSyncGpsBtn.textContent = this.syncAbortRequested
          ? 'Zastavuji…'
          : `Zastavit${prog}`;
      } else {
        this.els.mapSyncGpsBtn.textContent = `Dotáhnout vše (${pending})`;
      }
    }

    if (this.els.mapUploadGpxBtn) {
      this.els.mapUploadGpxBtn.hidden = Boolean(this.data.isDemo) || (this.data.players || []).length === 0;
    }

    if (this.els.mapHeatLegend) {
      this.els.mapHeatLegend.hidden = this.renderMode !== 'heat';
    }
  }

  renderPlayerChips() {
    const wrap = this.els.mapPlayerChips;
    if (!wrap || !this.data) return;

    const players = this.data.players || [];
    if (players.length === 0) {
      wrap.innerHTML = '';
      return;
    }

    const me = this.getDevicePlayer?.();
    const focusPlayer = (me && players.find((p) => p.id === me.id)) || players[0];
    const hasHidden = this.hiddenPlayerIds.size > 0;
    const isSingleFocus = players.length >= 3 && this.hiddenPlayerIds.size >= players.length - 1;
    let quickChipHtml = '';
    if (players.length >= 3 && focusPlayer) {
      const focusLabel =
        me && focusPlayer.id === me.id
          ? 'Jen já'
          : `Jen ${escapeHtml(String(focusPlayer.name || '').split(' ')[0] || '1.')}`;
      quickChipHtml = `
        <button
          type="button"
          class="curve-chip is-quick-toggle ${isSingleFocus ? 'is-active' : ''}"
          data-quick-map-toggle="1"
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
            data-quick-map-reset="1"
          >
            Všichni
          </button>
        `;
      }
    }

    wrap.innerHTML =
      quickChipHtml +
      players
        .map((p) => {
          const hidden = this.hiddenPlayerIds.has(p.id);
          return `
            <button
              type="button"
              class="curve-chip ${hidden ? 'is-off' : ''}"
              data-map-player-id="${escapeHtml(p.id)}"
              aria-pressed="${String(!hidden)}"
            >
              <span class="curve-chip-dot" style="background:${escapeHtml(p.color)}"></span>
              <span>${escapeHtml(p.name)}</span>
              <strong>${p.tracksCount}</strong>
            </button>
          `;
        })
        .join('');

    const applyFilterUpdate = () => {
      this.renderPlayerChips();
      this.renderHeaderAndControls();
      this.renderTracks();
      if (this.isFullscreen && this.historyEnabled) {
        this.renderHistoryList({ preserveSelection: true });
      }
    };

    const quickToggleBtn = wrap.querySelector('[data-quick-map-toggle]');
    if (quickToggleBtn && focusPlayer) {
      quickToggleBtn.addEventListener('click', () => {
        if (this.hiddenPlayerIds.size >= players.length - 1) {
          this.hiddenPlayerIds.clear();
        } else {
          this.hiddenPlayerIds = new Set(
            players.filter((p) => p.id !== focusPlayer.id).map((p) => p.id)
          );
        }
        applyFilterUpdate();
      });
    }
    const quickResetBtn = wrap.querySelector('[data-quick-map-reset]');
    if (quickResetBtn) {
      quickResetBtn.addEventListener('click', () => {
        this.hiddenPlayerIds.clear();
        applyFilterUpdate();
      });
    }

    wrap.querySelectorAll('[data-map-player-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.mapPlayerId;
        if (!pid) return;
        if (this.hiddenPlayerIds.has(pid)) {
          this.hiddenPlayerIds.delete(pid);
        } else {
          this.hiddenPlayerIds.add(pid);
        }
        applyFilterUpdate();
      });
    });
  }

  getVisibleTracks() {
    return this.decodedTracks.filter((t) => !this.hiddenPlayerIds.has(t.playerId));
  }

  renderTracks() {
    if (!this.map || !this.routeLayerGroup || typeof window.L === 'undefined') return;
    const L = window.L;
    this.routeLayerGroup.clearLayers();

    const visible = this.getVisibleTracks();
    const dimmingForHistory = this.isFullscreen && this.historyEnabled && visible.length > 0;
    if (this.els.mapHeatLegend) {
      this.els.mapHeatLegend.hidden = this.renderMode !== 'heat';
    }

    if (this.renderMode === 'heat') {
      if (this.heatCanvas) {
        this.heatCanvas.style.display = 'block';
        this.heatCanvas.style.opacity = dimmingForHistory ? '0.26' : '1';
      }
      this.drawHeatCanvas();

      // Add subtle transparent clickable polylines so users can still inspect who trained on any hotspot
      for (const track of visible) {
        const hitLine = L.polyline(track.points, {
          color: '#000000',
          weight: 10,
          opacity: 0.001,
          interactive: true,
        });
        hitLine.bindPopup(() => createTrackPopupHtml(track, track.points), { maxWidth: 260 });
        hitLine.addTo(this.routeLayerGroup);
      }
      return;
    }

    if (this.heatCanvas) {
      this.heatCanvas.style.display = 'none';
      this.heatCanvas.style.opacity = '1';
    }

    // Draw routes colored by player or by sport
    for (const track of visible) {
      const color =
        this.renderMode === 'sports'
          ? (SPORT_META[track.layer] || SPORT_META.other).color
          : track.playerColor;

      // Subtle light halo behind route for crisp contrast on satellite/topo maps
      L.polyline(track.points, {
        color: '#ffffff',
        weight: dimmingForHistory ? 3.5 : 5.2,
        opacity: dimmingForHistory ? 0.2 : 0.55,
        interactive: false,
      }).addTo(this.routeLayerGroup);

      const line = L.polyline(track.points, {
        color,
        weight: dimmingForHistory ? 2.2 : 3.1,
        opacity: dimmingForHistory ? 0.22 : 0.82,
        lineJoin: 'round',
        lineCap: 'round',
      });

      if (!dimmingForHistory) {
        line.on('mouseover', () => {
          line.setStyle({ weight: 5, opacity: 1 });
          line.bringToFront();
        });
        line.on('mouseout', () => {
          line.setStyle({ weight: 3.1, opacity: 0.82 });
        });
      }
      line.bindPopup(() => createTrackPopupHtml(track, track.points), { maxWidth: 260 });
      line.addTo(this.routeLayerGroup);
    }
  }

  drawHeatCanvas() {
    if (!this.map || !this.heatCanvas || !this.heatCtx) return;
    const size = this.map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const topLeft = this.map.containerPointToLayerPoint([0, 0]);
    window.L.DomUtil.setPosition(this.heatCanvas, topLeft);
    this.heatCanvas.width = size.x;
    this.heatCanvas.height = size.y;

    const ctx = this.heatCtx;
    ctx.clearRect(0, 0, size.x, size.y);

    const visible = this.getVisibleTracks();
    if (visible.length === 0) return;

    const zoom = this.map.getZoom();
    // Adaptive glow radius & alpha so both single routes and 50+ overlapping routes look vibrant
    const baseWeight = Math.max(4, Math.min(13, (zoom - 6) * 1.15));
    const perTrackAlpha = Math.max(0.14, Math.min(0.45, 2.2 / Math.sqrt(visible.length + 1)));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Pass 1: broad soft halo for density accumulation
    ctx.strokeStyle = `rgba(0, 0, 0, ${(perTrackAlpha * 0.55).toFixed(3)})`;
    ctx.lineWidth = baseWeight * 2.1;
    for (const track of visible) {
      ctx.beginPath();
      for (let i = 0; i < track.points.length; i += 1) {
        const pt = this.map.latLngToContainerPoint(track.points[i]);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }

    // Pass 2: tighter core stroke so individual roads/rivers stay legible
    ctx.strokeStyle = `rgba(0, 0, 0, ${perTrackAlpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(2.5, baseWeight * 0.85);
    for (const track of visible) {
      ctx.beginPath();
      for (let i = 0; i < track.points.length; i += 1) {
        const pt = this.map.latLngToContainerPoint(track.points[i]);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Colorize accumulated alpha channel using HEAT_PALETTE
    const img = ctx.getImageData(0, 0, size.x, size.y);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha === 0) continue;
      // Mild gamma boost so single tracks are still clearly visible
      const idx = Math.min(255, Math.round(Math.pow(alpha / 255, 0.72) * 255)) * 4;
      data[i] = HEAT_PALETTE[idx];
      data[i + 1] = HEAT_PALETTE[idx + 1];
      data[i + 2] = HEAT_PALETTE[idx + 2];
      data[i + 3] = HEAT_PALETTE[idx + 3];
    }
    ctx.putImageData(img, 0, 0);
  }

  fitToVisibleTracks() {
    if (!this.map || typeof window.L === 'undefined') return;
    const visible = this.getVisibleTracks();
    if (visible.length === 0) return;

    const bounds = window.L.latLngBounds([]);
    for (const track of visible) {
      if (Array.isArray(track.bounds) && track.bounds.length === 4) {
        bounds.extend([track.bounds[0], track.bounds[1]]);
        bounds.extend([track.bounds[2], track.bounds[3]]);
      } else {
        for (const pt of track.points) bounds.extend(pt);
      }
    }
    if (bounds.isValid()) {
      this.map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
    }
  }

  fitToTrack(track) {
    if (!this.map || typeof window.L === 'undefined' || !track) return;
    const L = window.L;
    let bounds;
    if (Array.isArray(track.bounds) && track.bounds.length === 4) {
      bounds = L.latLngBounds([
        [track.bounds[0], track.bounds[1]],
        [track.bounds[2], track.bounds[3]],
      ]);
    } else if (Array.isArray(track.points) && track.points.length > 0) {
      bounds = L.latLngBounds(track.points);
    }
    if (bounds && bounds.isValid()) {
      this.map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15, animate: true, duration: 0.32 });
    }
  }

  updateHistoryToggleUi() {
    if (!this.els.mapHistoryToggleBtn) return;
    this.els.mapHistoryToggleBtn.setAttribute('aria-pressed', String(this.historyEnabled));
    this.els.mapHistoryToggleBtn.classList.toggle('is-active', this.historyEnabled);
    this.els.mapHistoryToggleBtn.textContent = this.historyEnabled ? 'Historie: Zap' : 'Historie: Vyp';
  }

  setFullscreen(open) {
    const next = Boolean(open);
    if (this.isFullscreen === next) return;
    this.isFullscreen = next;

    if (this.els.gpsMapWorkspace) {
      this.els.gpsMapWorkspace.classList.toggle('is-fullscreen', next);
    }
    document.body.classList.toggle('is-map-fullscreen', next);
    if (this.els.gpsFsBar) {
      this.els.gpsFsBar.hidden = !next;
    }
    if (this.els.gpsHistoryPanel) {
      this.els.gpsHistoryPanel.hidden = !(next && this.historyEnabled);
    }
    this.updateHistoryToggleUi();

    if (next) {
      document.addEventListener('keydown', this._boundFsKeydown);
      window.addEventListener('resize', this._boundWindowResize);
      this.ensureMapInitialized();
      this.renderHeaderAndControls();
      this.renderTracks();
      if (this.historyEnabled) {
        this.renderHistoryList({ preserveSelection: false });
      }
      this.invalidateSize();
      setTimeout(() => {
        if (!this.isFullscreen) return;
        this.updateHistorySpacers({ recenter: true });
        this.invalidateSize();
        if (this.historyEnabled) {
          const visible = this.getVisibleTracks();
          if (visible[this.focusedTrackIndex]) {
            this.fitToTrack(visible[this.focusedTrackIndex]);
          }
        }
      }, 90);
    } else {
      document.removeEventListener('keydown', this._boundFsKeydown);
      window.removeEventListener('resize', this._boundWindowResize);
      if (this._fitDebounceTimer) {
        clearTimeout(this._fitDebounceTimer);
        this._fitDebounceTimer = null;
      }
      if (this.focusLayerGroup) this.focusLayerGroup.clearLayers();
      if (this.els.gpsFocusHud) this.els.gpsFocusHud.hidden = true;
      this.renderTracks();
      this.invalidateSize();
      setTimeout(() => {
        this.invalidateSize();
        this.fitToVisibleTracks();
      }, 90);
    }
  }

  setHistoryEnabled(enabled) {
    this.historyEnabled = Boolean(enabled);
    this.updateHistoryToggleUi();
    if (this.els.gpsHistoryPanel) {
      this.els.gpsHistoryPanel.hidden = !(this.isFullscreen && this.historyEnabled);
    }

    if (!this.isFullscreen) return;

    if (this.historyEnabled) {
      this.renderTracks();
      this.renderHistoryList({ preserveSelection: true });
      this.invalidateSize();
      setTimeout(() => {
        if (!this.isFullscreen || !this.historyEnabled) return;
        this.updateHistorySpacers({ recenter: true });
        this.invalidateSize();
        const visible = this.getVisibleTracks();
        if (visible[this.focusedTrackIndex]) {
          this.fitToTrack(visible[this.focusedTrackIndex]);
        }
      }, 90);
    } else {
      if (this._fitDebounceTimer) {
        clearTimeout(this._fitDebounceTimer);
        this._fitDebounceTimer = null;
      }
      if (this.focusLayerGroup) this.focusLayerGroup.clearLayers();
      if (this.els.gpsFocusHud) this.els.gpsFocusHud.hidden = true;
      this.renderTracks();
      this.invalidateSize();
      setTimeout(() => {
        this.invalidateSize();
        this.fitToVisibleTracks();
      }, 90);
    }
  }

  handleFullscreenKeydown(e) {
    if (!this.isFullscreen || !this.historyEnabled) return;
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.stepHistory(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.stepHistory(1);
    }
  }

  updateHistorySpacers({ recenter = false } = {}) {
    const scroller = this.els.gpsHistoryScroller;
    if (!scroller || scroller.clientHeight <= 0) return;
    const ITEM_HEIGHT = 68;
    const pad = Math.max(0, Math.floor((scroller.clientHeight - ITEM_HEIGHT) / 2));
    scroller.style.paddingTop = `${pad}px`;
    scroller.style.paddingBottom = `${pad}px`;

    if (recenter) {
      const targetEl = scroller.querySelector(`[data-history-index="${this.focusedTrackIndex}"]`);
      if (targetEl) {
        this._suppressScrollSync = true;
        const targetTop =
          targetEl.offsetTop - Math.max(0, Math.floor((scroller.clientHeight - targetEl.offsetHeight) / 2));
        scroller.scrollTop = targetTop;
        requestAnimationFrame(() => {
          this._suppressScrollSync = false;
        });
      }
    }
  }

  renderHistoryList({ preserveSelection = true } = {}) {
    const scroller = this.els.gpsHistoryScroller;
    if (!scroller) return;
    const tracks = this.getVisibleTracks();

    if (this.els.gpsFsCount) {
      this.els.gpsFsCount.textContent = `${tracks.length} GPS ${
        tracks.length === 1 ? 'trasa' : tracks.length <= 4 ? 'trasy' : 'tras'
      }`;
    }

    if (tracks.length === 0) {
      scroller.innerHTML =
        '<div class="gps-history-empty">V tomto filtru nejsou žádné GPS aktivity.</div>';
      if (this.els.gpsHistoryCounter) this.els.gpsHistoryCounter.textContent = '0 / 0';
      if (this.els.gpsHistoryPrevBtn) this.els.gpsHistoryPrevBtn.disabled = true;
      if (this.els.gpsHistoryNextBtn) this.els.gpsHistoryNextBtn.disabled = true;
      if (this.focusLayerGroup) this.focusLayerGroup.clearLayers();
      if (this.els.gpsFocusHud) this.els.gpsFocusHud.hidden = true;
      return;
    }

    let nextIdx = 0;
    if (preserveSelection && this.focusedTrackId) {
      const found = tracks.findIndex((t) => t.id === this.focusedTrackId);
      nextIdx = found >= 0 ? found : Math.min(this.focusedTrackIndex, tracks.length - 1);
    }
    this.focusedTrackIndex = Math.max(0, nextIdx);

    scroller.innerHTML = tracks
      .map((track, idx) => {
        const sp = SPORT_META[track.layer] || SPORT_META.other;
        const metrics = [];
        if (track.distanceKm > 0) metrics.push(`${track.distanceKm} km`);
        if (track.movingMin > 0) metrics.push(`${track.movingMin} min`);
        if (track.load > 0) metrics.push(`${track.load} TSS`);
        const isCentered = idx === this.focusedTrackIndex;
        return `
          <button
            type="button"
            class="gps-history-item${isCentered ? ' is-centered' : ''}"
            role="option"
            aria-selected="${String(isCentered)}"
            data-history-index="${idx}"
            data-track-id="${escapeHtml(track.id)}"
          >
            <div class="gps-hi-top">
              <span class="gps-hi-player">
                <i class="map-popup-dot" style="background:${escapeHtml(track.playerColor)}"></i>
                <strong>${escapeHtml(track.playerName)}</strong>
              </span>
              <span class="gps-hi-date">${escapeHtml(formatShortDate(track.date))}</span>
            </div>
            <div class="gps-hi-bottom">
              <span class="gps-hi-title">${escapeHtml(track.name)}</span>
              <span class="gps-hi-meta" style="color:${sp.color}">${escapeHtml(sp.label)}${
                metrics.length ? ` · ${escapeHtml(metrics[0])}` : ''
              }</span>
            </div>
          </button>
        `;
      })
      .join('');

    scroller.querySelectorAll('.gps-history-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.historyIndex);
        if (Number.isFinite(idx)) {
          this.scrollToHistoryIndex(idx, { smooth: true });
        }
      });
    });

    this.updateHistorySpacers({ recenter: true });
    this.applyFocusedTrack(this.focusedTrackIndex, { fit: true, immediateFit: true });
  }

  onHistoryScroll() {
    if (!this.isFullscreen || !this.historyEnabled || this._suppressScrollSync) return;
    if (this._scrollRaf) return;
    this._scrollRaf = requestAnimationFrame(() => {
      this._scrollRaf = null;
      const scroller = this.els.gpsHistoryScroller;
      if (!scroller) return;
      const items = scroller.querySelectorAll('.gps-history-item');
      if (items.length === 0) return;

      const centerY = scroller.scrollTop + scroller.clientHeight / 2;
      let closestIdx = this.focusedTrackIndex;
      let minDist = Infinity;
      for (const el of items) {
        const midY = el.offsetTop + el.offsetHeight / 2;
        const dist = Math.abs(midY - centerY);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = Number(el.dataset.historyIndex);
        }
      }
      if (Number.isFinite(closestIdx) && closestIdx !== this.focusedTrackIndex) {
        this.applyFocusedTrack(closestIdx, { fit: true, immediateFit: false });
      }
    });
  }

  stepHistory(delta) {
    const tracks = this.getVisibleTracks();
    if (tracks.length === 0) return;
    const nextIdx = Math.max(0, Math.min(tracks.length - 1, this.focusedTrackIndex + delta));
    this.scrollToHistoryIndex(nextIdx, { smooth: true });
  }

  scrollToHistoryIndex(idx, { smooth = true } = {}) {
    const tracks = this.getVisibleTracks();
    const scroller = this.els.gpsHistoryScroller;
    if (tracks.length === 0 || !scroller) return;
    const clamped = Math.max(0, Math.min(tracks.length - 1, idx));
    const item = scroller.querySelector(`[data-history-index="${clamped}"]`);
    if (item) {
      const targetTop =
        item.offsetTop - Math.max(0, Math.floor((scroller.clientHeight - item.offsetHeight) / 2));
      this._suppressScrollSync = true;
      scroller.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
      setTimeout(() => {
        this._suppressScrollSync = false;
      }, smooth ? 320 : 60);
    }
    this.applyFocusedTrack(clamped, { fit: true, immediateFit: !smooth });
  }

  applyFocusedTrack(idx, { fit = true, immediateFit = false } = {}) {
    const tracks = this.getVisibleTracks();
    if (!this.map || !this.focusLayerGroup || typeof window.L === 'undefined' || tracks.length === 0) {
      return;
    }
    const clamped = Math.max(0, Math.min(tracks.length - 1, idx));
    const track = tracks[clamped];
    this.focusedTrackIndex = clamped;
    this.focusedTrackId = track.id;

    if (this.els.gpsHistoryScroller) {
      this.els.gpsHistoryScroller.querySelectorAll('.gps-history-item').forEach((el) => {
        const active = Number(el.dataset.historyIndex) === clamped;
        el.classList.toggle('is-centered', active);
        el.setAttribute('aria-selected', String(active));
      });
    }
    if (this.els.gpsHistoryCounter) {
      this.els.gpsHistoryCounter.textContent = `${clamped + 1} / ${tracks.length}`;
    }
    if (this.els.gpsHistoryPrevBtn) {
      this.els.gpsHistoryPrevBtn.disabled = clamped <= 0;
    }
    if (this.els.gpsHistoryNextBtn) {
      this.els.gpsHistoryNextBtn.disabled = clamped >= tracks.length - 1;
    }

    const L = window.L;
    const sp = SPORT_META[track.layer] || SPORT_META.other;
    const routeColor = this.renderMode === 'sports' ? sp.color : track.playerColor;

    this.focusLayerGroup.clearLayers();
    L.polyline(track.points, {
      color: '#ffffff',
      weight: 8,
      opacity: 0.94,
      lineJoin: 'round',
      lineCap: 'round',
      interactive: false,
    }).addTo(this.focusLayerGroup);

    const activeLine = L.polyline(track.points, {
      color: routeColor,
      weight: 4.6,
      opacity: 1,
      lineJoin: 'round',
      lineCap: 'round',
    });
    activeLine.bindPopup(() => createTrackPopupHtml(track, track.points), { maxWidth: 260 });
    activeLine.addTo(this.focusLayerGroup);

    const startPt = track.points[0];
    const endPt = track.points[track.points.length - 1];
    if (startPt) {
      L.circleMarker(startPt, {
        radius: 6,
        fillColor: '#16a34a',
        color: '#ffffff',
        weight: 2,
        fillOpacity: 1,
        interactive: false,
      }).addTo(this.focusLayerGroup);
    }
    if (endPt) {
      L.circleMarker(endPt, {
        radius: 6,
        fillColor: '#dc2626',
        color: '#ffffff',
        weight: 2,
        fillOpacity: 1,
        interactive: false,
      }).addTo(this.focusLayerGroup);
    }

    if (this.els.gpsFocusHud) {
      const mid = track.points[Math.floor(track.points.length / 2)] || startPt || [50.08, 14.42];
      const mapyUrl = `https://mapy.com/fnc/v1/showmap?mapset=${
        track.layer === 'nordic' ? 'winter' : 'outdoor'
      }&center=${mid[1].toFixed(5)},${mid[0].toFixed(5)}&zoom=14&marker=true`;
      const metrics = [];
      if (track.distanceKm > 0) metrics.push(`${track.distanceKm} km`);
      if (track.movingMin > 0) metrics.push(`${track.movingMin} min`);
      if (track.load > 0) metrics.push(`${track.load} TSS`);

      this.els.gpsFocusHud.innerHTML = `
        <div class="gps-hud-top">
          <span class="map-popup-dot" style="background:${escapeHtml(track.playerColor)}"></span>
          <strong>${escapeHtml(track.playerName)}</strong>
          <span class="gps-hud-sport" style="color:${sp.color}">${escapeHtml(sp.label)}</span>
        </div>
        <div class="gps-hud-title">${escapeHtml(track.name)}</div>
        <div class="gps-hud-bottom">
          <span>${escapeHtml(formatFullDate(track.date))}${
            metrics.length ? ` · ${escapeHtml(metrics.join(' · '))}` : ''
          }</span>
          <a href="${mapyUrl}" target="_blank" rel="noopener noreferrer">Mapy.com →</a>
        </div>
      `;
      this.els.gpsFocusHud.hidden = false;
    }

    if (fit) {
      if (this._fitDebounceTimer) clearTimeout(this._fitDebounceTimer);
      if (immediateFit) {
        this.fitToTrack(track);
      } else {
        this._fitDebounceTimer = setTimeout(() => {
          this._fitDebounceTimer = null;
          this.fitToTrack(track);
        }, 140);
      }
    }
  }

  async syncMissingGps() {
    if (this.isSyncingGps) return;
    this.isSyncingGps = true;
    this.syncAbortRequested = false;

    const roomCode = this.getRoomCode();
    const period = this.getPeriod();
    const layer = this.getLayer();
    const initialTotal = Math.max(1, this.data?.pendingGpsCount || 0);
    let totalChecked = 0;
    let totalFound = 0;
    let remaining = initialTotal;
    let staleLoops = 0;

    this.syncProgress = { done: 0, total: initialTotal, found: 0 };
    this.renderHeaderAndControls();

    let batchIdx = 0;
    let needsFinalReload = false;

    try {
      while (!this.syncAbortRequested && remaining > 0) {
        const res = await this.apiFetch(`/api/rooms/${encodeURIComponent(roomCode)}/map/sync`, {
          method: 'POST',
          body: JSON.stringify({ period, layer, maxBatch: 32 }),
        });

        batchIdx += 1;
        totalChecked += res.checkedCount || 0;
        totalFound += res.withGpsCount || 0;
        remaining = res.remainingCount || 0;

        this.syncProgress = {
          done: totalChecked,
          total: Math.max(initialTotal, totalChecked + remaining),
          found: totalFound,
        };
        this.renderHeaderAndControls();

        // Reload map on first batch, then every 3rd batch when new tracks arrived (saves bandwidth vs reloading every batch)
        const shouldReloadNow =
          (res.withGpsCount || 0) > 0 && (batchIdx === 1 || batchIdx % 3 === 0);
        if (shouldReloadNow) {
          await this.load({ force: true, autoFit: batchIdx === 1 });
          needsFinalReload = false;
        } else if ((res.checkedCount || 0) > 0) {
          needsFinalReload = true;
        }

        if (res.rateLimited) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        if ((res.checkedCount || 0) === 0) {
          staleLoops += 1;
          if (staleLoops >= 2) break;
        } else {
          staleLoops = 0;
        }
      }

      if (needsFinalReload) {
        await this.load({ force: true, autoFit: totalFound > 0 && batchIdx <= 1 });
      }

      if (this.syncAbortRequested) {
        this.showToast(`Stahování pozastaveno (${totalFound} nových GPS tras uloženo).`);
      } else if (totalFound > 0) {
        this.showToast(`Hotovo! Načteno ${totalFound} GPS tras pro všechny hráče v období.`);
      } else {
        this.showToast(`Zkontrolováno ${totalChecked} aktivit, bez nových GPS souřadnic.`);
      }
    } catch (err) {
      this.showToast(err.message || 'Synchronizace GPS tras selhala.');
    } finally {
      this.isSyncingGps = false;
      this.syncAbortRequested = false;
      this.syncProgress = null;
      this.renderHeaderAndControls();
    }
  }

  async uploadGpxFiles(files) {
    const players = this.data?.players || [];
    if (players.length === 0) return;

    const roomCode = this.getRoomCode();
    const adminToken = this.getRoomAdminToken(roomCode);
    const me = this.getDevicePlayer();
    const mePlayer = me ? players.find((p) => p.id === me.id) : null;
    const meToken = mePlayer ? this.getPlayerToken(roomCode, mePlayer.id) : null;

    let targetPlayer = null;
    let playerToken = null;
    if (mePlayer && meToken) {
      targetPlayer = mePlayer;
      playerToken = meToken;
    } else if (adminToken) {
      targetPlayer = mePlayer || players[0];
      playerToken = targetPlayer ? this.getPlayerToken(roomCode, targetPlayer.id) : null;
    } else {
      for (const p of players) {
        const tok = this.getPlayerToken(roomCode, p.id);
        if (tok) {
          targetPlayer = p;
          playerToken = tok;
          break;
        }
      }
    }

    if (!targetPlayer || (!playerToken && !adminToken)) {
      this.showToast(
        'Nahrávat GPX soubory může správce místnosti nebo hráč připojený vlastním API klíčem / CSV.'
      );
      return;
    }

    try {
      const payloadFiles = await Promise.all(
        files.slice(0, 25).map(async (f) => ({
          filename: f.name,
          content: await f.text(),
        }))
      );
      const headers = {};
      if (playerToken) headers['x-player-token'] = playerToken;
      if (adminToken) headers['x-room-admin-token'] = adminToken;
      const res = await this.apiFetch(
        `/api/rooms/${encodeURIComponent(roomCode)}/players/${encodeURIComponent(targetPlayer.id)}/gpx`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ files: payloadFiles }),
        }
      );
      this.showToast(
        `Nahráno ${res.addedCount} GPX ${
          res.addedCount === 1 ? 'trasa' : res.addedCount <= 4 ? 'trasy' : 'tras'
        } pro hráče ${targetPlayer.name}.`
      );
      await this.load({ force: true, autoFit: true });
    } catch (err) {
      this.showToast(err.message || 'Nahrání GPX selhalo.');
    }
  }
}
