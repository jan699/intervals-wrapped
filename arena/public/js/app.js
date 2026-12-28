import {
  escapeHtml,
  formatFullDate,
  formatMetricValue,
  formatRelativeSync,
  formatShortDate,
} from './format.js';
import { RaceCanvas } from './raceCanvas.js';
import { StatsView } from './statsView.js';
import { generateShareCard } from './shareCard.js';
import { GpsMapView } from './gpsMapView.js';

const COLOR_OPTIONS = [
  '#0EA5E9',
  '#FF5A36',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#38BDF8',
  '#F97316',
  '#22C55E',
  '#EAB308',
  '#FB7185',
];

const LAYER_ACCENTS = {
  water: '#0284C7',
  cycling: '#EA580C',
  strength: '#B45309',
  running: '#C83E2B',
  nordic: '#0891B2',
  all: '#15803D',
};

const LAYER_LABELS = {
  all: 'Celkový závod',
  water: 'Kanoepolo & Kajak',
  cycling: 'Cyklistika',
  strength: 'Síla & Posilovna',
  running: 'Běh',
  nordic: 'Běžkování',
};

const AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000;
const THEME_STORAGE_KEY = 'arena_theme';
const themeMediaQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

function getSavedTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // ignore storage errors
  }
  return null;
}

function getInitialTheme() {
  return getSavedTheme() || (themeMediaQuery?.matches ? 'dark' : 'light');
}

function applyTheme(theme, { persist = false } = {}) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', next === 'dark' ? '#0b0f17' : '#f4f5f7');
  }
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }
  const toggleBtn = document.getElementById('themeToggleBtn');
  if (toggleBtn) {
    const isDark = next === 'dark';
    toggleBtn.setAttribute('aria-pressed', String(isDark));
    toggleBtn.setAttribute(
      'title',
      isDark ? 'Přepnout na světlý režim' : 'Přepnout na tmavý režim'
    );
    toggleBtn.setAttribute(
      'aria-label',
      isDark ? 'Přepnout na světlý režim' : 'Přepnout na tmavý režim'
    );
  }
  const menuLabel = document.getElementById('themeMenuLabel');
  const menuSub = document.getElementById('themeMenuSub');
  if (menuLabel) {
    menuLabel.textContent = next === 'dark' ? 'Světlý režim' : 'Tmavý režim';
  }
  if (menuSub) {
    menuSub.textContent =
      next === 'dark' ? 'Aktivní: tmavý vzhled' : 'Aktivní: světlý vzhled';
  }
}

// Apply theme immediately on module load (no inline script required under CSP)
applyTheme(getInitialTheme());

const state = {
  viewMode: shouldShowWelcomeOnBoot() ? 'welcome' : 'room',
  roomCode: getInitialRoomCode(),
  activeTab: 'race',
  layer: 'all',
  metric: 'load',
  period: '30d',
  planLayer: 'all',
  snapshot: null,
  selectedPlayerId: null,
  frameIndex: 0,
  isPlaying: false,
  playSpeed: 1,
  playTimer: null,
  overtakeTimer: null,
  joinMode: 'api',
  joinColor: COLOR_OPTIONS[0],
  revealedDecisions: new Set(),
  autoSyncAttemptedAt: new Map(),
  isAutoSyncing: false,
};

function shouldShowWelcomeOnBoot() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('room')) return false;
  try {
    return !localStorage.getItem('arena_last_room');
  } catch {
    return true;
  }
}

function getInitialRoomCode() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('room');
  if (fromUrl) return fromUrl.toUpperCase();
  try {
    return localStorage.getItem('arena_last_room') || 'DEMO-POLO';
  } catch {
    return 'DEMO-POLO';
  }
}

function getSavedPlayerToken(roomCode, playerId) {
  try {
    const map = JSON.parse(localStorage.getItem('arena_player_tokens') || '{}');
    return map[`${roomCode}:${playerId}`] || null;
  } catch {
    return null;
  }
}

function savePlayerToken(roomCode, playerId, token) {
  try {
    const map = JSON.parse(localStorage.getItem('arena_player_tokens') || '{}');
    map[`${roomCode}:${playerId}`] = token;
    localStorage.setItem('arena_player_tokens', JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function removeSavedPlayerToken(roomCode, playerId) {
  try {
    const map = JSON.parse(localStorage.getItem('arena_player_tokens') || '{}');
    delete map[`${roomCode}:${playerId}`];
    localStorage.setItem('arena_player_tokens', JSON.stringify(map));
  } catch {
    // ignore
  }
}

function getRoomAdminToken(roomCode) {
  try {
    const map = JSON.parse(localStorage.getItem('arena_room_admin_tokens') || '{}');
    return map[roomCode] || null;
  } catch {
    return null;
  }
}

function saveRoomAdminToken(roomCode, token) {
  if (!token) return;
  try {
    const map = JSON.parse(localStorage.getItem('arena_room_admin_tokens') || '{}');
    map[roomCode] = token;
    localStorage.setItem('arena_room_admin_tokens', JSON.stringify(map));
  } catch {
    // ignore
  }
}

function removeRoomAdminToken(roomCode) {
  try {
    const map = JSON.parse(localStorage.getItem('arena_room_admin_tokens') || '{}');
    delete map[roomCode];
    localStorage.setItem('arena_room_admin_tokens', JSON.stringify(map));
  } catch {
    // ignore
  }
}

function getKnownRoomCodes() {
  const codes = new Set();
  const addCode = (raw) => {
    const clean = String(raw || '')
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 24);
    if (clean && clean !== 'DEMO-POLO') codes.add(clean);
  };
  try {
    const arr = JSON.parse(localStorage.getItem('arena_known_rooms') || '[]');
    if (Array.isArray(arr)) arr.forEach(addCode);
  } catch {
    // ignore
  }
  try {
    addCode(localStorage.getItem('arena_last_room'));
  } catch {
    // ignore
  }
  try {
    const adminMap = JSON.parse(localStorage.getItem('arena_room_admin_tokens') || '{}');
    Object.keys(adminMap || {}).forEach(addCode);
  } catch {
    // ignore
  }
  try {
    const playerMap = JSON.parse(localStorage.getItem('arena_player_tokens') || '{}');
    Object.keys(playerMap || {}).forEach((k) => addCode(String(k).split(':')[0]));
  } catch {
    // ignore
  }
  addCode(state.roomCode);
  return [...codes].slice(0, 10);
}

function rememberKnownRoom(code) {
  const clean = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  if (!clean || clean === 'DEMO-POLO') return;
  try {
    const existing = JSON.parse(localStorage.getItem('arena_known_rooms') || '[]');
    const next = [clean, ...(Array.isArray(existing) ? existing : []).filter((c) => c !== clean)].slice(0, 10);
    localStorage.setItem('arena_known_rooms', JSON.stringify(next));
  } catch {
    // ignore
  }
}

function forgetKnownRoom(code) {
  const clean = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  if (!clean) return;
  try {
    const existing = JSON.parse(localStorage.getItem('arena_known_rooms') || '[]');
    const next = (Array.isArray(existing) ? existing : []).filter((c) => c !== clean);
    localStorage.setItem('arena_known_rooms', JSON.stringify(next));
  } catch {
    // ignore
  }
}

const PLAYER_BATCH_SIZE = 4;

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function isNetworkFetchError(err) {
  return (
    err instanceof TypeError ||
    /failed to fetch|load failed|networkerror|network request failed/i.test(String(err?.message || ''))
  );
}

async function apiFetch(url, options = {}) {
  const { retryOnNetworkError = false, ...fetchOpts } = options;
  const method = String(fetchOpts.method || 'GET').toUpperCase();
  const canRetry = retryOnNetworkError || method === 'GET';
  const maxAttempts = canRetry ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'Content-Type': 'application/json', ...(fetchOpts.headers || {}) },
        ...fetchOpts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Chyba serveru (HTTP ${res.status}).`);
      }
      return data;
    } catch (err) {
      if (isNetworkFetchError(err)) {
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        throw new Error(
          'Spojení se serverem bylo přerušeno nebo vypršel časový limit (Failed to fetch). Zkus to prosím znovu.'
        );
      }
      throw err;
    }
  }
}

// DOM Elements
const els = {
  brandHomeBtn: document.getElementById('brandHomeBtn'),
  welcomeScreen: document.getElementById('welcomeScreen'),
  welcomeCreateRoomBtn: document.getElementById('welcomeCreateRoomBtn'),
  welcomeDemoBtn: document.getElementById('welcomeDemoBtn'),
  welcomeEnterCodeForm: document.getElementById('welcomeEnterCodeForm'),
  welcomeRoomCodeInput: document.getElementById('welcomeRoomCodeInput'),
  welcomeEnterCodeBtn: document.getElementById('welcomeEnterCodeBtn'),
  welcomeCodeError: document.getElementById('welcomeCodeError'),
  welcomeSavedRoomsSection: document.getElementById('welcomeSavedRoomsSection'),
  welcomeSavedRoomsGrid: document.getElementById('welcomeSavedRoomsGrid'),
  welcomeDemoLinks: document.querySelectorAll('.welcome-demo-link'),
  roomTitle: document.getElementById('roomTitle'),
  roomCodeDisplay: document.getElementById('roomCodeDisplay'),
  roomSwitchBtn: document.getElementById('roomSwitchBtn'),
  headerMenuWrap: document.getElementById('headerMenuWrap'),
  headerMenuBtn: document.getElementById('headerMenuBtn'),
  headerMenuLabel: document.getElementById('headerMenuLabel'),
  headerMenuDropdown: document.getElementById('headerMenuDropdown'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  themeMenuBtn: document.getElementById('themeMenuBtn'),
  themeMenuLabel: document.getElementById('themeMenuLabel'),
  themeMenuSub: document.getElementById('themeMenuSub'),
  deviceIdentityBtn: document.getElementById('deviceIdentityBtn'),
  deviceIdentityLabel: document.getElementById('deviceIdentityLabel'),
  adminManageBtn: document.getElementById('adminManageBtn'),
  copyInviteBtn: document.getElementById('copyInviteBtn'),
  syncRoomBtn: document.getElementById('syncRoomBtn'),
  syncDot: document.getElementById('syncDot'),
  lastSyncedLabel: document.getElementById('lastSyncedLabel'),
  openJoinBtn: document.getElementById('openJoinBtn'),
  emptyJoinBtn: document.getElementById('emptyJoinBtn'),
  mainNavTabs: document.querySelectorAll('.main-nav-tab'),
  navDecisionsBadge: document.getElementById('navDecisionsBadge'),
  viewRace: document.getElementById('view-race'),
  viewStats: document.getElementById('view-stats'),
  viewMap: document.getElementById('view-map'),
  viewDecisions: document.getElementById('view-decisions'),
  viewPlan: document.getElementById('view-plan'),
  mapLayerSelect: document.getElementById('mapLayerSelect'),
  mapBasemapSelect: document.getElementById('mapBasemapSelect'),
  mapModeBtns: document.querySelectorAll('#mapModeGroup .seg-btn'),
  mapPeriodBtns: document.querySelectorAll('#mapPeriodGroup .seg-btn'),
  mapStatusText: document.getElementById('mapStatusText'),
  mapHeatLegend: document.getElementById('mapHeatLegend'),
  mapFitBoundsBtn: document.getElementById('mapFitBoundsBtn'),
  mapFullscreenBtn: document.getElementById('mapFullscreenBtn'),
  gpsMapWorkspace: document.getElementById('gpsMapWorkspace'),
  gpsFsBar: document.getElementById('gpsFsBar'),
  gpsFsTitle: document.getElementById('gpsFsTitle'),
  gpsFsCount: document.getElementById('gpsFsCount'),
  mapHistoryToggleBtn: document.getElementById('mapHistoryToggleBtn'),
  mapFsFitBtn: document.getElementById('mapFsFitBtn'),
  mapExitFullscreenBtn: document.getElementById('mapExitFullscreenBtn'),
  gpsFocusHud: document.getElementById('gpsFocusHud'),
  gpsHistoryPanel: document.getElementById('gpsHistoryPanel'),
  gpsHistoryCounter: document.getElementById('gpsHistoryCounter'),
  gpsHistoryPrevBtn: document.getElementById('gpsHistoryPrevBtn'),
  gpsHistoryNextBtn: document.getElementById('gpsHistoryNextBtn'),
  gpsHistoryCloseBtn: document.getElementById('gpsHistoryCloseBtn'),
  gpsHistoryScroller: document.getElementById('gpsHistoryScroller'),
  mapSyncGpsBtn: document.getElementById('mapSyncGpsBtn'),
  mapUploadGpxBtn: document.getElementById('mapUploadGpxBtn'),
  mapGpxFileInput: document.getElementById('mapGpxFileInput'),
  gpsMapCanvas: document.getElementById('gpsMapCanvas'),
  mapPlayerChips: document.getElementById('mapPlayerChips'),
  mapyKeyHint: document.getElementById('mapyKeyHint'),
  statsLayerSelect: document.getElementById('statsLayerSelect'),
  statsPeriodBtns: document.querySelectorAll('#statsPeriodGroup .seg-btn'),
  statsPieMetricSelect: document.getElementById('statsPieMetricSelect'),
  statsPieContainer: document.getElementById('statsPieContainer'),
  statsCurveModeBtns: document.querySelectorAll('#statsCurveModeGroup .seg-btn'),
  statsCurvesContainer: document.getElementById('statsCurvesContainer'),
  statsBuddyPlayerFilter: document.getElementById('statsBuddyPlayerFilter'),
  statsBuddiesContainer: document.getElementById('statsBuddiesContainer'),
  statsHeatmapPlayerSelect: document.getElementById('statsHeatmapPlayerSelect'),
  statsHeatmapContainer: document.getElementById('statsHeatmapContainer'),
  statsFormContainer: document.getElementById('statsFormContainer'),
  statsDuelPlayerA: document.getElementById('statsDuelPlayerA'),
  statsDuelPlayerB: document.getElementById('statsDuelPlayerB'),
  statsDuelSwapBtn: document.getElementById('statsDuelSwapBtn'),
  statsDuelContainer: document.getElementById('statsDuelContainer'),
  openShareCardBtn: document.getElementById('openShareCardBtn'),
  openShareCardMenuBtn: document.getElementById('openShareCardMenuBtn'),
  installPwaBtn: document.getElementById('installPwaBtn'),
  shareCardModalBackdrop: document.getElementById('shareCardModalBackdrop'),
  closeShareCardModalBtn: document.getElementById('closeShareCardModalBtn'),
  shareCardModeBtns: document.querySelectorAll('#shareCardModeGroup .seg-btn'),
  shareCardDownloadBtn: document.getElementById('shareCardDownloadBtn'),
  shareCardCopyBtn: document.getElementById('shareCardCopyBtn'),
  shareCardNativeShareBtn: document.getElementById('shareCardNativeShareBtn'),
  shareCardPreviewImg: document.getElementById('shareCardPreviewImg'),
  layerDropdown: document.getElementById('layerDropdown'),
  layerDropdownBtn: document.getElementById('layerDropdownBtn'),
  layerDropdownMenu: document.getElementById('layerDropdownMenu'),
  layerDropdownSwatch: document.getElementById('layerDropdownSwatch'),
  layerDropdownLabel: document.getElementById('layerDropdownLabel'),
  layerTabs: document.querySelectorAll('.layer-option'),
  periodBtns: document.querySelectorAll('#periodGroup .seg-btn'),
  metricSelect: document.getElementById('metricSelect'),
  arenaLayerTitle: document.getElementById('arenaLayerTitle'),
  arenaLayerDesc: document.getElementById('arenaLayerDesc'),
  teamLoadVal: document.getElementById('teamLoadVal'),
  teamTimeVal: document.getElementById('teamTimeVal'),
  teamDistVal: document.getElementById('teamDistVal'),
  raceCanvas: document.getElementById('raceCanvas'),
  canvasEmpty: document.getElementById('canvasEmpty'),
  overtakeBanner: document.getElementById('overtakeBanner'),
  playReplayBtn: document.getElementById('playReplayBtn'),
  speedToggleBtn: document.getElementById('speedToggleBtn'),
  timelineSlider: document.getElementById('timelineSlider'),
  timelineDateLabel: document.getElementById('timelineDateLabel'),
  playerCountTag: document.getElementById('playerCountTag'),
  standingsList: document.getElementById('standingsList'),
  hiddenPlayersBar: document.getElementById('hiddenPlayersBar'),
  overtakeList: document.getElementById('overtakeList'),
  teamPlanList: document.getElementById('teamPlanList'),
  questsBoard: document.getElementById('questsBoard'),
  planFilterSelect: document.getElementById('planFilterSelect'),
  jumpToAllLayerBtn: document.getElementById('jumpToAllLayerBtn'),
  decisionsSection: document.getElementById('decisionsSection'),
  decisionsList: document.getElementById('decisionsList'),
  decisionsCountTag: document.getElementById('decisionsCountTag'),
  // Drawer
  playerDrawerBackdrop: document.getElementById('playerDrawerBackdrop'),
  drawerCapNumber: document.getElementById('drawerCapNumber'),
  drawerPlayerName: document.getElementById('drawerPlayerName'),
  drawerPlayerMeta: document.getElementById('drawerPlayerMeta'),
  drawerBody: document.getElementById('drawerBody'),
  drawerFooter: document.getElementById('drawerFooter'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  // Join Modal
  joinModalBackdrop: document.getElementById('joinModalBackdrop'),
  closeJoinModalBtn: document.getElementById('closeJoinModalBtn'),
  cancelJoinBtn: document.getElementById('cancelJoinBtn'),
  joinTabs: document.querySelectorAll('[data-join-mode]'),
  apiFieldsSection: document.getElementById('apiFieldsSection'),
  csvFieldsSection: document.getElementById('csvFieldsSection'),
  joinForm: document.getElementById('joinForm'),
  joinName: document.getElementById('joinName'),
  joinCap: document.getElementById('joinCap'),
  joinAthleteId: document.getElementById('joinAthleteId'),
  joinApiKey: document.getElementById('joinApiKey'),
  joinCsvFile: document.getElementById('joinCsvFile'),
  colorPickerRow: document.getElementById('colorPickerRow'),
  joinError: document.getElementById('joinError'),
  submitJoinBtn: document.getElementById('submitJoinBtn'),
  // Room Modal
  roomModalBackdrop: document.getElementById('roomModalBackdrop'),
  closeRoomModalBtn: document.getElementById('closeRoomModalBtn'),
  enterCodeForm: document.getElementById('enterCodeForm'),
  enterRoomCodeInput: document.getElementById('enterRoomCodeInput'),
  roomList: document.getElementById('roomList'),
  createRoomForm: document.getElementById('createRoomForm'),
  newRoomName: document.getElementById('newRoomName'),
  newRoomCode: document.getElementById('newRoomCode'),
  newRoomTeamApiKey: document.getElementById('newRoomTeamApiKey'),
  loadFollowedBtn: document.getElementById('loadFollowedBtn'),
  followedPickerWrap: document.getElementById('followedPickerWrap'),
  followedCountLabel: document.getElementById('followedCountLabel'),
  followedAthletesList: document.getElementById('followedAthletesList'),
  selectAllFollowedBtn: document.getElementById('selectAllFollowedBtn'),
  clearAllFollowedBtn: document.getElementById('clearAllFollowedBtn'),
  createRoomBtn: document.getElementById('createRoomBtn'),
  roomError: document.getElementById('roomError'),
  // Identity Modal
  identityModalBackdrop: document.getElementById('identityModalBackdrop'),
  closeIdentityModalBtn: document.getElementById('closeIdentityModalBtn'),
  identityPickerList: document.getElementById('identityPickerList'),
  skipIdentityBtn: document.getElementById('skipIdentityBtn'),
  openAdminFromIdentityBtn: document.getElementById('openAdminFromIdentityBtn'),
  // Admin Modal
  adminModalBackdrop: document.getElementById('adminModalBackdrop'),
  closeAdminModalBtn: document.getElementById('closeAdminModalBtn'),
  adminModalTitle: document.getElementById('adminModalTitle'),
  adminModalSub: document.getElementById('adminModalSub'),
  adminUnlockForm: document.getElementById('adminUnlockForm'),
  adminUnlockApiKey: document.getElementById('adminUnlockApiKey'),
  adminUnlockError: document.getElementById('adminUnlockError'),
  cancelAdminUnlockBtn: document.getElementById('cancelAdminUnlockBtn'),
  submitAdminUnlockBtn: document.getElementById('submitAdminUnlockBtn'),
  adminPanelBody: document.getElementById('adminPanelBody'),
  adminLoadFollowedBtn: document.getElementById('adminLoadFollowedBtn'),
  adminFollowedWrap: document.getElementById('adminFollowedWrap'),
  adminFollowedCount: document.getElementById('adminFollowedCount'),
  adminAddSelectedBtn: document.getElementById('adminAddSelectedBtn'),
  adminFollowedList: document.getElementById('adminFollowedList'),
  adminPlayersList: document.getElementById('adminPlayersList'),
  adminDeleteRoomBtn: document.getElementById('adminDeleteRoomBtn'),
  adminPanelError: document.getElementById('adminPanelError'),
  // Invite & Guide Modal
  inviteModalBackdrop: document.getElementById('inviteModalBackdrop'),
  closeInviteModalBtn: document.getElementById('closeInviteModalBtn'),
  inviteRoomCodeBadge: document.getElementById('inviteRoomCodeBadge'),
  inviteRoomCodeInline: document.getElementById('inviteRoomCodeInline'),
  inviteRoomUrlInput: document.getElementById('inviteRoomUrlInput'),
  inviteCopyLinkBtn: document.getElementById('inviteCopyLinkBtn'),
  toast: document.getElementById('toast'),
};

const raceCanvas = new RaceCanvas(els.raceCanvas, {
  onSelectPlayer: (playerId) => openPlayerDrawer(playerId),
});

const statsView = new StatsView(els, {
  onSelectPlayer: (playerId) => openPlayerDrawer(playerId),
  getDevicePlayer: () => getResolvedDevicePlayer(),
});

const gpsMapView = new GpsMapView(els, {
  apiFetch,
  showToast,
  getRoomCode: () => state.roomCode,
  getLayer: () => state.layer,
  getPeriod: () => state.period,
  getDevicePlayer: () => getResolvedDevicePlayer(),
  getPlayerToken: (roomCode, playerId) => getSavedPlayerToken(roomCode, playerId),
  getRoomAdminToken: (roomCode) => getRoomAdminToken(roomCode),
});

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3400);
}

function showOvertakeBanner(text) {
  els.overtakeBanner.textContent = text;
  els.overtakeBanner.classList.add('is-visible');
  clearTimeout(state.overtakeTimer);
  state.overtakeTimer = setTimeout(() => {
    els.overtakeBanner.classList.remove('is-visible');
  }, 2400);
}

function setActiveAccent(layer) {
  const accent = LAYER_ACCENTS[layer] || LAYER_ACCENTS.water;
  document.documentElement.style.setProperty('--accent-active', accent);
}

async function renderWelcomeSavedRooms() {
  if (!els.welcomeSavedRoomsSection || !els.welcomeSavedRoomsGrid) return;
  const known = getKnownRoomCodes();
  if (known.length === 0) {
    els.welcomeSavedRoomsSection.hidden = true;
    els.welcomeSavedRoomsGrid.innerHTML = '';
    return;
  }
  try {
    const data = await apiFetch(`/api/rooms?codes=${encodeURIComponent(known.join(','))}`);
    const privateRooms = (data.rooms || []).filter((r) => !r.isDemo);
    if (privateRooms.length === 0) {
      els.welcomeSavedRoomsSection.hidden = true;
      els.welcomeSavedRoomsGrid.innerHTML = '';
      return;
    }
    els.welcomeSavedRoomsSection.hidden = false;
    els.welcomeSavedRoomsGrid.innerHTML = privateRooms
      .map((r) => {
        const isAdmin = Boolean(getRoomAdminToken(r.code));
        const badge = isAdmin ? ' · 👑 Správce' : '';
        return `
          <button type="button" class="welcome-saved-card" data-saved-room="${escapeHtml(r.code)}">
            <div>
              <strong>${escapeHtml(r.name)}</strong>
              <div class="welcome-saved-meta">${r.playerCount} hráčů${badge}</div>
            </div>
            <span class="room-pill-code">${escapeHtml(r.code)}</span>
          </button>
        `;
      })
      .join('');

    els.welcomeSavedRoomsGrid.querySelectorAll('.welcome-saved-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        enterRoom(btn.dataset.savedRoom);
      });
    });
  } catch {
    els.welcomeSavedRoomsSection.hidden = true;
  }
}

function showWelcomeScreen() {
  state.viewMode = 'welcome';
  if (gpsMapView.isFullscreen) gpsMapView.setFullscreen(false);
  stopReplay();
  closeHeaderMenu();
  closePlayerDrawer();
  document.body.classList.add('is-welcome');
  if (els.welcomeScreen) els.welcomeScreen.hidden = false;
  if (els.roomTitle) els.roomTitle.textContent = 'Online tréninková aréna pro Intervals.icu';
  if (els.welcomeCodeError) els.welcomeCodeError.hidden = true;

  const url = new URL(window.location.href);
  if (url.searchParams.has('room')) {
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  }

  renderWelcomeSavedRooms();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function enterRoom(roomCode, { tab = 'race' } = {}) {
  const cleanCode = String(roomCode || 'DEMO-POLO')
    .trim()
    .toUpperCase();
  state.viewMode = 'room';
  state.roomCode = cleanCode || 'DEMO-POLO';
  document.body.classList.remove('is-welcome');
  if (els.welcomeScreen) els.welcomeScreen.hidden = true;
  switchMainTab(tab);
  await loadRaceSnapshot();
  if (tab === 'map') {
    gpsMapView.load({ force: true, autoFit: true }).then(() => gpsMapView.invalidateSize());
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateUrlRoom(code) {
  localStorage.setItem('arena_last_room', code);
  rememberKnownRoom(code);
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  window.history.replaceState({}, '', url.toString());
}

async function loadRaceSnapshot({ keepFrame = false } = {}) {
  stopReplay();
  setActiveAccent(state.layer);

  try {
    const query = new URLSearchParams({
      layer: state.layer,
      metric: state.metric,
      period: state.period,
    });
    const data = await apiFetch(
      `/api/rooms/${encodeURIComponent(state.roomCode)}/race?${query.toString()}`
    );
    state.snapshot = data;
    updateUrlRoom(data.room.code);

    const maxFrame = Math.max(0, (data.frames?.length || 1) - 1);
    state.frameIndex = keepFrame ? Math.min(state.frameIndex, maxFrame) : maxFrame;

    renderHeaderAndTotals();
    renderHiddenPlayers();
    renderOvertakeFeed();
    renderDecisions();
    renderTeamPlan();
    renderQuestsBoard();
    renderCurrentFrame();
    statsView.update(data);
    if (state.activeTab === 'map') {
      gpsMapView.load({ force: true });
    } else {
      gpsMapView.lastLoadedSignature = null;
    }
    maybePromptDeviceIdentity();
    maybeAutoSyncRoom();
  } catch (err) {
    if (state.roomCode !== 'DEMO-POLO') {
      if (/nebyla nalezena/i.test(err.message || '')) {
        forgetKnownRoom(state.roomCode);
      }
      showToast(`${err.message} Přepínám na DEMO-POLO.`);
      state.roomCode = 'DEMO-POLO';
      return loadRaceSnapshot();
    }
    showToast(err.message);
  }
}

async function syncRoomInBatches(code, { onProgress } = {}) {
  const players = Array.isArray(state.snapshot?.standings) ? state.snapshot.standings : [];
  const syncableIds =
    state.snapshot?.room?.code === code
      ? players
          .filter((p) => !p.isDemo && (p.source === 'api' || p.source === 'followed'))
          .map((p) => p.id)
      : [];

  if (syncableIds.length <= PLAYER_BATCH_SIZE) {
    return apiFetch(`/api/rooms/${encodeURIComponent(code)}/sync`, {
      method: 'POST',
      retryOnNetworkError: true,
    });
  }

  const chunks = chunkArray(syncableIds, PLAYER_BATCH_SIZE);
  const aggregate = {
    syncedCount: 0,
    totalActivities: 0,
    totalEvents: 0,
    totalDecisions: 0,
    gpsTracksFetched: 0,
    failedBatches: 0,
    results: [],
  };
  let processed = 0;

  for (let i = 0; i < chunks.length; i += 1) {
    const batchIds = chunks[i];
    const isLast = i === chunks.length - 1;
    if (typeof onProgress === 'function') {
      onProgress(processed, syncableIds.length);
    }
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/sync`, {
        method: 'POST',
        retryOnNetworkError: true,
        body: JSON.stringify({
          playerIds: batchIds,
          skipGpsPrefetch: !isLast,
        }),
      });
      aggregate.syncedCount += res.syncedCount || 0;
      aggregate.totalActivities += res.totalActivities || 0;
      aggregate.totalEvents += res.totalEvents || 0;
      aggregate.totalDecisions += res.totalDecisions || 0;
      aggregate.gpsTracksFetched += res.gpsTracksFetched || 0;
      if (Array.isArray(res.results)) {
        aggregate.results.push(...res.results);
      }
    } catch {
      aggregate.failedBatches += 1;
    }
    processed += batchIds.length;
  }

  if (typeof onProgress === 'function') {
    onProgress(syncableIds.length, syncableIds.length);
  }
  if (aggregate.syncedCount === 0 && aggregate.failedBatches === chunks.length) {
    throw new Error('Synchronizace selhala – zkontroluj připojení k serveru a zkus to znovu.');
  }
  return aggregate;
}

async function maybeAutoSyncRoom() {
  const snap = state.snapshot;
  if (!snap || snap.room.isDemo || !snap.room.hasSyncablePlayers) return;
  if (state.isAutoSyncing) return;

  const code = snap.room.code;
  const now = Date.now();
  const lastAttempt = state.autoSyncAttemptedAt.get(code) || 0;
  if (now - lastAttempt < AUTO_SYNC_INTERVAL_MS) return;

  const lastSyncedMs = snap.room.lastSyncedAt ? Date.parse(snap.room.lastSyncedAt) : 0;
  if (lastSyncedMs && now - lastSyncedMs < AUTO_SYNC_INTERVAL_MS) return;

  state.autoSyncAttemptedAt.set(code, now);
  state.isAutoSyncing = true;
  if (els.syncDot) els.syncDot.classList.add('is-syncing');
  if (els.lastSyncedLabel) els.lastSyncedLabel.textContent = 'Aktualizuji…';

  try {
    const res = await syncRoomInBatches(code, {
      onProgress: (done, total) => {
        if (els.lastSyncedLabel && state.roomCode === code) {
          els.lastSyncedLabel.textContent = `Aktualizuji ${done}/${total}…`;
        }
      },
    });
    if (res.syncedCount > 0 && state.roomCode === code) {
      await loadRaceSnapshot({ keepFrame: true });
    }
  } catch {
    // Silent background sync – don't disturb user with error toast
  } finally {
    state.isAutoSyncing = false;
    if (els.syncDot) els.syncDot.classList.remove('is-syncing');
    if (state.snapshot) renderHeaderAndTotals();
  }
}

function renderHiddenPlayers() {
  const hiddenList = state.snapshot?.hiddenPlayers || [];
  if (!els.hiddenPlayersBar) return;

  if (hiddenList.length === 0) {
    els.hiddenPlayersBar.hidden = true;
    els.hiddenPlayersBar.innerHTML = '';
    return;
  }

  const roomAdminToken = getRoomAdminToken(state.roomCode);
  els.hiddenPlayersBar.hidden = false;
  els.hiddenPlayersBar.innerHTML = `
    <div class="hidden-players-head">Skrytí hráči (${hiddenList.length})</div>
    <div class="hidden-players-chips">
      ${hiddenList
        .map((p) => {
          const savedToken = getSavedPlayerToken(state.roomCode, p.id);
          const canManage = !p.isDemo && (Boolean(savedToken) || Boolean(roomAdminToken));
          return `
            <div class="hidden-player-chip">
              <span class="hidden-player-dot" style="background: ${escapeHtml(p.color || '#0EA5E9')}"></span>
              <span class="hidden-player-name">${escapeHtml(p.name)}</span>
              ${
                canManage
                  ? `<button
                       type="button"
                       class="hidden-chip-btn unhide-player-btn"
                       data-player-id="${escapeHtml(p.id)}"
                       data-player-name="${escapeHtml(p.name)}"
                       title="Znovu zobrazit hráče v závodě"
                     >
                       Zobrazit
                     </button>
                     <button
                       type="button"
                       class="hidden-chip-btn is-danger delete-hidden-player-btn"
                       data-player-id="${escapeHtml(p.id)}"
                       data-player-name="${escapeHtml(p.name)}"
                       title="Trvale smazat hráče z místnosti (jen správce)"
                       aria-label="Smazat ${escapeHtml(p.name)}"
                     >✕</button>`
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  els.hiddenPlayersBar.querySelectorAll('.unhide-player-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pid = btn.dataset.playerId;
      const pname = btn.dataset.playerName || 'Hráč';
      btn.disabled = true;
      try {
        const headers = {};
        const savedToken = getSavedPlayerToken(state.roomCode, pid);
        const adminTok = getRoomAdminToken(state.roomCode);
        if (savedToken) headers['x-player-token'] = savedToken;
        if (adminTok) headers['x-room-admin-token'] = adminTok;
        await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/players/${encodeURIComponent(pid)}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ hidden: false }),
        });
        showToast(`${pname} je opět zobrazen(a) v závodě.`);
        await loadRaceSnapshot();
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
      }
    });
  });

  els.hiddenPlayersBar.querySelectorAll('.delete-hidden-player-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pid = btn.dataset.playerId;
      const pname = btn.dataset.playerName || 'hráče';
      if (
        !window.confirm(
          `Opravdu trvale smazat hráče „${pname}“ z této místnosti? Ostatní hráči ho už nebudou moct zobrazit zpět.\n\n(Platí jen pro tuto webovou stránku – v Intervals.icu se nic nezmění.)`
        )
      ) {
        return;
      }
      btn.disabled = true;
      try {
        const headers = {};
        const savedToken = getSavedPlayerToken(state.roomCode, pid);
        const adminTok = getRoomAdminToken(state.roomCode);
        if (savedToken) headers['x-player-token'] = savedToken;
        if (adminTok) headers['x-room-admin-token'] = adminTok;
        await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/players/${encodeURIComponent(pid)}`, {
          method: 'DELETE',
          headers,
        });
        removeSavedPlayerToken(state.roomCode, pid);
        showToast(`Hráč „${pname}“ byl trvale smazán z místnosti.`);
        await loadRaceSnapshot();
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
      }
    });
  });
}

function renderHeaderAndTotals() {
  const snap = state.snapshot;
  if (!snap) return;

  els.roomTitle.textContent = `${snap.room.name} · ${snap.config.periodLabel}`;
  els.roomCodeDisplay.textContent = snap.room.code;
  els.arenaLayerTitle.textContent = `${snap.config.layerMeta.label} – Živý závod`;
  els.arenaLayerDesc.textContent =
    state.layer === 'all'
      ? `${snap.config.layerMeta.description} + bonus za splněné plánované questy!`
      : snap.config.layerMeta.description;

  els.teamLoadVal.textContent = `${Math.round(snap.teamTotals.load)} TSS`;
  els.teamTimeVal.textContent = `${snap.teamTotals.time} h`;
  els.teamDistVal.textContent = `${snap.teamTotals.distance} km`;

  const maxFrame = Math.max(0, (snap.frames?.length || 1) - 1);
  els.timelineSlider.max = String(maxFrame);
  els.timelineSlider.value = String(state.frameIndex);

  const count = snap.standings.length;
  els.playerCountTag.textContent =
    count === 1 ? '1 hráč' : count >= 2 && count <= 4 ? `${count} hráči` : `${count} hráčů`;
  els.canvasEmpty.hidden = count > 0;

  // Last synced indicator on Sync button
  if (els.lastSyncedLabel) {
    if (state.isAutoSyncing) {
      els.lastSyncedLabel.textContent = 'Aktualizuji…';
    } else if (snap.room.isDemo) {
      els.lastSyncedLabel.textContent = 'Ukázková data';
    } else if (snap.room.lastSyncedAt) {
      els.lastSyncedLabel.textContent = formatRelativeSync(snap.room.lastSyncedAt);
    } else {
      els.lastSyncedLabel.textContent = 'Načíst data';
    }
  }

  // Device identity & Admin items inside header dropdown menu
  const me = getResolvedDevicePlayer();
  const isAdmin = !snap.room.isDemo && Boolean(getRoomAdminToken(snap.room.code));

  if (els.deviceIdentityBtn && els.deviceIdentityLabel) {
    const showIdentity = !snap.room.isDemo && count > 0;
    els.deviceIdentityBtn.hidden = !showIdentity;
    if (showIdentity) {
      els.deviceIdentityLabel.textContent = me ? `Hráč: ${me.name}` : 'Kdo jsi?';
    }
  }

  if (els.adminManageBtn) {
    els.adminManageBtn.hidden = !isAdmin;
  }

  if (els.headerMenuLabel && els.headerMenuBtn) {
    if (isAdmin && me) {
      els.headerMenuLabel.textContent = `${me.name} · Správce`;
    } else if (isAdmin) {
      els.headerMenuLabel.textContent = 'Správce';
    } else if (me) {
      els.headerMenuLabel.textContent = me.name;
    } else {
      els.headerMenuLabel.textContent = 'Menu';
    }
    els.headerMenuBtn.classList.toggle('is-admin-active', isAdmin);
    els.headerMenuBtn.classList.toggle('is-identified', Boolean(me) && !isAdmin);
  }

  // Update badge on Rozhodování tab (unanswered current-week situations)
  if (els.navDecisionsBadge) {
    const decisions = snap.decisions || [];
    const currentWeek = decisions.filter((d) => (d.weekOffset ?? 0) === 0);
    const activeCtx = getActivePlayerForDecisions();
    const activePlayer = activeCtx?.player || null;
    const unansweredCount = activePlayer
      ? currentWeek.filter((d) => !d.answers.some((a) => a.playerId === activePlayer.id)).length
      : currentWeek.length;

    els.navDecisionsBadge.hidden = unansweredCount <= 0;
    els.navDecisionsBadge.textContent = String(unansweredCount);
  }
}

function renderCurrentFrame({ announceOvertakes = false } = {}) {
  const snap = state.snapshot;
  if (!snap) return;

  const frames = snap.frames || [];
  const frame = frames[state.frameIndex] || null;
  const playerMap = new Map(snap.standings.map((p) => [p.id, p]));

  let orderedPlayers = [];
  let surgeIds = [];

  if (frame && frame.entries.length > 0) {
    orderedPlayers = frame.entries
      .map((entry) => {
        const base = playerMap.get(entry.playerId);
        if (!base) return null;
        return {
          ...base,
          rank: entry.rank,
          currentValue: entry.value,
          delta: entry.delta,
          progress: entry.progress,
        };
      })
      .filter(Boolean);

    if (announceOvertakes && frame.overtakes && frame.overtakes.length > 0) {
      const ev = frame.overtakes[0];
      surgeIds = frame.overtakes.map((o) => o.playerId);
      const passedText = ev.passedName ? ` předjel(a) ${ev.passedName}` : '';
      showOvertakeBanner(`⚡ ${ev.playerName}${passedText} na ${ev.toRank}. místo!`);
    }
  } else {
    orderedPlayers = snap.standings.map((p) => ({
      ...p,
      currentValue: p.score,
      delta: 0,
    }));
  }

  els.timelineSlider.value = String(state.frameIndex);
  els.timelineDateLabel.textContent = frame ? formatFullDate(frame.date) : '–';

  raceCanvas.setScene({
    layer: state.layer,
    metric: state.metric,
    players: orderedPlayers,
    selectedPlayerId: state.selectedPlayerId,
    triggerSurgeIds: surgeIds,
  });

  renderStandingsList(orderedPlayers);
}

function renderStandingsList(players) {
  const leaderVal = players.length > 0 ? players[0].currentValue : 0;
  const deviceMe = getResolvedDevicePlayer();

  if (players.length === 0) {
    els.standingsList.innerHTML =
      '<li class="overtake-item">Zatím žádní hráči. Připoj se přes tlačítko nahoře.</li>';
    return;
  }

  els.standingsList.innerHTML = players
    .map((p, idx) => {
      const rank = idx + 1;
      const gap = rank === 1 ? 0 : Math.max(0, leaderVal - p.currentValue);
      const gapText =
        rank === 1 ? 'Lídr závodu' : `-${formatMetricValue(gap, state.metric)}`;
      const selectedClass = p.id === state.selectedPlayerId ? 'is-selected' : '';
      const rankClass = rank <= 3 ? `rank-${rank}` : '';
      const isMe = Boolean(deviceMe && deviceMe.id === p.id);
      const isMeClass = isMe ? 'is-me' : '';
      const isMeTag = isMe ? '<span class="me-pill">Ty</span>' : '';
      const progressPct =
        leaderVal > 0
          ? Math.max(0, Math.min(100, Math.round((p.currentValue / leaderVal) * 100)))
          : 0;

      const questMeta =
        state.layer === 'all' && p.questStats?.completed > 0
          ? `<span class="quest-badge-inline">★ +${p.questStats.bonusLoad} TSS</span>`
          : `<span>Série ${p.streak} d</span>`;

      return `
        <li
          class="standing-row ${selectedClass} ${isMeClass}"
          data-player-id="${escapeHtml(p.id)}"
          style="--row-progress: ${progressPct}%; --row-color: ${escapeHtml(p.color)}"
        >
          <span class="rank-badge ${rankClass}">#${rank}</span>
          <span class="cap-chip" style="background: ${escapeHtml(p.color)}">${escapeHtml(p.capNumber)}</span>
          <div class="standing-info">
            <div class="standing-name">${escapeHtml(p.name)} ${isMeTag}</div>
            <div class="standing-meta">
              <span>CTL ${p.wellness?.ctl ?? 0}</span>
              ${questMeta}
            </div>
          </div>
          <div class="standing-score">
            <div class="standing-val">${escapeHtml(formatMetricValue(p.currentValue, state.metric))}</div>
            <div class="standing-gap">${escapeHtml(gapText)}</div>
          </div>
        </li>
      `;
    })
    .join('');

  els.standingsList.querySelectorAll('.standing-row').forEach((row) => {
    row.addEventListener('click', () => {
      openPlayerDrawer(row.dataset.playerId);
    });
  });
}

function renderOvertakeFeed() {
  const overtakes = state.snapshot?.overtakes || [];
  if (overtakes.length === 0) {
    els.overtakeList.innerHTML =
      '<li class="overtake-item"><span>Zatím bez změn pořadí v tomto období.</span></li>';
    return;
  }

  const recent = [...overtakes].reverse().slice(0, 8);
  els.overtakeList.innerHTML = recent
    .map((ev) => {
      const target = ev.passedName ? ` přes ${escapeHtml(ev.passedName)}` : '';
      return `
        <li class="overtake-item">
          <span><strong>${escapeHtml(ev.playerName)}</strong> → ${ev.toRank}. místo${target}</span>
          <span class="overtake-date">${formatShortDate(ev.date)}</span>
        </li>
      `;
    })
    .join('');
}

function getSavedFollowedIdentity(roomCode) {
  try {
    const map = JSON.parse(localStorage.getItem('arena_followed_identity') || '{}');
    return map[roomCode] || null;
  } catch {
    return null;
  }
}

function saveFollowedIdentity(roomCode, playerId) {
  try {
    const map = JSON.parse(localStorage.getItem('arena_followed_identity') || '{}');
    if (playerId) map[roomCode] = playerId;
    else delete map[roomCode];
    localStorage.setItem('arena_followed_identity', JSON.stringify(map));
  } catch {
    // ignore
  }
}

function hasDismissedIdentityPrompt(roomCode) {
  try {
    return sessionStorage.getItem(`arena_identity_dismissed_${roomCode}`) === '1';
  } catch {
    return false;
  }
}

function dismissIdentityPrompt(roomCode) {
  try {
    sessionStorage.setItem(`arena_identity_dismissed_${roomCode}`, '1');
  } catch {
    // ignore
  }
}

function getResolvedDevicePlayer() {
  const standings = state.snapshot?.standings || [];
  const savedId = getSavedFollowedIdentity(state.roomCode);
  if (savedId) {
    const found = standings.find((p) => p.id === savedId);
    if (found) return found;
  }
  for (const p of standings) {
    if (getSavedPlayerToken(state.roomCode, p.id)) return p;
  }
  return null;
}

function getActivePlayerForDecisions() {
  const standings = state.snapshot?.standings || [];
  const followedPlayers = standings.filter((p) => p.source === 'followed');
  const savedId = getSavedFollowedIdentity(state.roomCode);

  // 1. If device explicitly picked a player identity in this room
  if (savedId) {
    const chosen = standings.find((p) => p.id === savedId);
    if (chosen) {
      const token = getSavedPlayerToken(state.roomCode, chosen.id) || '';
      if (chosen.source === 'followed') {
        return { player: chosen, token, isFollowedMode: true, followedPlayers };
      }
      if (token || chosen.isDemo) {
        return { player: chosen, token, isFollowedMode: false };
      }
    }
  }

  // 2. Prefer player connected by this browser (saved personal playerToken)
  for (const p of standings) {
    const token = getSavedPlayerToken(state.roomCode, p.id);
    if (token) {
      return { player: p, token, isFollowedMode: false };
    }
  }

  // 3. If room has followed players (imported via 1 team API key), default to first followed player
  if (followedPlayers.length > 0) {
    return { player: followedPlayers[0], token: '', isFollowedMode: true, followedPlayers };
  }

  // 4. In DEMO-POLO allow testing directly as first demo player
  if (state.snapshot?.room?.isDemo && standings.length > 0) {
    const demoPlayer = standings.find((p) => p.isDemo) || standings[0];
    return { player: demoPlayer, token: '', isFollowedMode: false };
  }
  return null;
}

function getWeekBadgeMeta(weekOffset) {
  if (weekOffset === 0) return { label: 'Tento týden', cls: 'week-current' };
  if (weekOffset === -1) return { label: 'Minulý týden', cls: 'week-adjacent' };
  if (weekOffset === 1) return { label: 'Příští týden', cls: 'week-adjacent' };
  if (weekOffset < -1) return { label: `Před ${Math.abs(weekOffset)} týdny`, cls: 'week-other' };
  return { label: `Za ${weekOffset} týdny`, cls: 'week-other' };
}

function renderDecisions() {
  const snap = state.snapshot;
  if (!snap || !els.decisionsSection || !els.decisionsList) return;

  const decisions = snap.decisions || [];
  const count = decisions.length;
  els.decisionsCountTag.textContent =
    count === 1 ? '1 situace' : count >= 2 && count <= 4 ? `${count} situace` : `${count} situací`;

  if (count === 0) {
    els.decisionsList.innerHTML =
      '<p class="field-hint">Zatím žádné aktivity typu „Rozhodování“ v kalendáři. Přidej situaci v Intervals.icu s názvem začínajícím na „Rozhodování“ a klikni na Synchronizovat.</p>';
    return;
  }

  const activeCtx = getActivePlayerForDecisions();
  const activePlayer = activeCtx?.player || null;

  const renderCard = (dec) => {
    const myAnswer = activePlayer
      ? dec.answers.find((a) => a.playerId === activePlayer.id) || null
      : null;
    const isRevealed = Boolean(myAnswer) || state.revealedDecisions.has(dec.key);
    const isCurrentWeek = dec.weekOffset === 0;
    const isAdjacentWeek = dec.weekOffset === -1 || dec.weekOffset === 1;
    const shouldOpenByDefault =
      state.revealedDecisions.has(dec.key) || (isCurrentWeek && !myAnswer);

    const weekBadge = getWeekBadgeMeta(dec.weekOffset ?? 0);
    const abTotal = dec.votesA + dec.votesB;
    const pctA = abTotal > 0 ? Math.round((dec.votesA / abTotal) * 100) : 0;
    const pctB = abTotal > 0 ? 100 - pctA : 0;

    const statusBadge = myAnswer
      ? `<span class="quest-reward-pill is-done">✓ Odpovězeno (${escapeHtml(myAnswer.choice)})</span>`
      : '<span class="quest-reward-pill">Quest +15 TSS</span>';

    const formatDecisionPromptHtml = (rawText) => {
      const lines = String(rawText || '')
        .split(/\r?\n/)
        .map((l) => l.trimEnd());
      const blocks = [];
      let current = [];

      const flush = () => {
        if (current.length > 0) {
          blocks.push(current.join('\n').trim());
          current = [];
        }
      };

      for (const line of lines) {
        if (!line.trim()) {
          flush();
        } else if (/^(Modelov[áa]\s+situace|Volba|Zm[ěe]na|Rozhodov[áa]n[íi]|Rozhodnut[íi])\s*(:|$)/i.test(line.trim())) {
          flush();
          current.push(line.trim());
        } else {
          current.push(line);
        }
      }
      flush();

      return blocks
        .map((blk) => {
          const escaped = escapeHtml(blk).replace(
            /^(Modelov[áa]\s+situace|Volba|Zm[ěe]na|Samostatn[ěe][^.:]*|Rozhodov[áa]n[íi]|Rozhodnut[íi])(:?)/i,
            '<strong class="decision-prompt-label">$1$2</strong>'
          );
          const isMeta = /^(Rozhodov[áa]n[íi]|Rozhodnut[íi]|Dostane[šs]-li|Samostatn[ěe])/i.test(blk);
          return `<p class="decision-desc-block ${isMeta ? 'is-meta' : ''}">${escaped}</p>`;
        })
        .join('');
    };

    const descHtml = dec.description
      ? `<div class="decision-desc-structured">${formatDecisionPromptHtml(dec.description)}</div>`
      : '<p class="field-hint">Bez popisu situace v Intervals.icu.</p>';

    const canWriteDirectly =
      Boolean(activePlayer) &&
      (Boolean(activePlayer.isDemo) || (activePlayer.source === 'api' && Boolean(activeCtx?.token)));

    let formHtml = '';
    if (!canWriteDirectly) {
      const personalDate =
        (activePlayer && dec.playerEvents?.[activePlayer.id]?.date) || dec.date;
      if (myAnswer) {
        formHtml = `
          <div class="decision-intervals-guide is-completed">
            <div class="decision-guide-head">
              <span class="decision-guide-status">✓ Odpověď z Intervals.icu (${escapeHtml(activePlayer.name)} · Volba ${escapeHtml(myAnswer.choice)}) · +15 TSS</span>
              <a
                href="https://intervals.icu"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-ghost btn-sm"
              >
                Intervals.icu ↗
              </a>
            </div>
          </div>
        `;
      } else {
        formHtml = `
          <div class="decision-intervals-guide">
            <div class="decision-guide-head">
              <span class="field-hint">Vyplň v Intervals.icu (${formatFullDate(personalDate)}) pro bonus <strong>+15 TSS</strong></span>
              <a
                href="https://intervals.icu"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-primary btn-sm"
              >
                Vyplnit v Intervals.icu ↗
              </a>
            </div>
            <details class="decision-mini-guide">
              <summary>Jak na to?</summary>
              <ol class="decision-guide-steps">
                <li>Otevři aktivitu <strong>${escapeHtml(dec.name)}</strong> ve svém kalendáři v Intervals.icu.</li>
                <li>Klikni na <strong>Mark done</strong> a do poznámky napiš svou volbu a důvod (např. <code>Moje volba: A, protože…</code>).</li>
                <li>Vrať se sem – po synchronizaci se odpověď zobrazí týmu a přičte se bonus <strong>+15 TSS</strong>.</li>
              </ol>
              <div class="decision-guide-foot">
                <span class="field-hint">Chceš odpovídat přímo tady?</span>
                <button type="button" class="btn btn-ghost btn-sm open-join-inline-btn">
                  Připojit vlastní API
                </button>
              </div>
            </details>
          </div>
        `;
      }
    } else {
      const selectedChoice = myAnswer?.choice === 'B' ? 'B' : myAnswer?.choice === 'A' ? 'A' : '';
      const canSyncApi = activePlayer.source === 'api' && !activePlayer.isDemo;

      const syncCheckboxHtml = canSyncApi
        ? `<label class="sync-checkbox">
             <input type="checkbox" name="syncToIntervals" checked />
             <span>Zapsat i do Intervals.icu (<strong>${escapeHtml(activePlayer.name)}</strong>)</span>
           </label>`
        : `<span class="field-hint">Odpovídáš jako <strong>${escapeHtml(activePlayer.name)}</strong>${activePlayer.isDemo ? ' (Demo)' : ''}</span>`;

      formHtml = `
        <form class="decision-form" data-decision-key="${escapeHtml(dec.key)}">
          <input type="hidden" name="choice" value="${escapeHtml(selectedChoice)}" />
          <div class="choice-row">
            <button type="button" class="choice-btn ${selectedChoice === 'A' ? 'is-selected' : ''}" data-choice="A">
              Možnost A
            </button>
            <button type="button" class="choice-btn ${selectedChoice === 'B' ? 'is-selected' : ''}" data-choice="B">
              Možnost B
            </button>
          </div>
          <textarea
            class="decision-textarea"
            name="reason"
            placeholder="Proč je tahle varianta lepší? Napiš své zdůvodnění…"
            maxlength="1200"
            required
          >${escapeHtml(myAnswer?.reason || '')}</textarea>
          <div class="decision-form-foot">
            ${syncCheckboxHtml}
            <button type="submit" class="btn btn-primary btn-sm">
              ${myAnswer ? 'Upravit odpověď' : 'Odeslat odpověď'}
            </button>
          </div>
        </form>
      `;
    }

    const answersListHtml = isRevealed
      ? dec.answers.length > 0
        ? `<ul class="decision-answers-list">
            ${dec.answers
              .map((a) => {
                const pillCls = a.choice === 'A' ? 'choice-A' : a.choice === 'B' ? 'choice-B' : 'choice-other';
                const syncTag = a.syncedToIntervals ? ' · Intervals ✓' : '';
                const reasonStr = String(a.reason || '');
                const isLong = reasonStr.length > 130 || reasonStr.split('\n').length > 2;
                const previewLine = reasonStr.split('\n')[0].slice(0, 110);
                const reasonHtml = isLong
                  ? `<details class="answer-collapsible">
                       <summary class="answer-collapsible-summary">
                         <span>${escapeHtml(previewLine)}${reasonStr.length > 110 ? '…' : ''}</span>
                         <span class="answer-expand-hint">Rozbalit ▾</span>
                       </summary>
                       <div class="decision-answer-reason">${escapeHtml(reasonStr)}</div>
                     </details>`
                  : `<div class="decision-answer-reason">${escapeHtml(reasonStr)}</div>`;

                return `
                  <li class="decision-answer-item">
                    <div class="decision-answer-head">
                      <span><strong>${escapeHtml(a.playerName)}</strong><span class="field-hint">${syncTag}</span></span>
                      <span class="choice-pill ${pillCls}">Volba ${escapeHtml(a.choice)}</span>
                    </div>
                    ${reasonHtml}
                  </li>
                `;
              })
              .join('')}
          </ul>`
        : '<p class="field-hint">Zatím nikdo neodpověděl – buď první!</p>'
      : dec.totalVotes > 0
        ? `<button type="button" class="btn btn-ghost btn-sm reveal-answers-btn" data-decision-key="${escapeHtml(dec.key)}">
             Zobrazit odpovědi týmu (${dec.totalVotes})
           </button>`
        : '<p class="field-hint">Zatím bez odpovědí týmu.</p>';

    const coachControlHtml =
      isRevealed && dec.coachControl
        ? `<div class="coach-control-box">
             <strong>Kontrola trenéra:</strong> ${escapeHtml(dec.coachControl)}
           </div>`
        : dec.coachControl
          ? '<p class="field-hint">🔒 Kontrola trenéra se odemkne po odeslání tvé odpovědi.</p>'
          : '';

    const cardClasses = [
      'decision-card',
      myAnswer ? 'is-answered' : '',
      isAdjacentWeek ? 'is-adjacent-week' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const miniPollHtml =
      abTotal > 0
        ? `<span class="decision-mini-poll" title="Poměr hlasů A (${dec.votesA}) vs. B (${dec.votesB})">
             <span>A ${pctA}%</span>
             <span class="decision-mini-bar">
               <span class="poll-bar-a" style="width:${pctA}%"></span>
               <span class="poll-bar-b" style="width:${pctB}%"></span>
             </span>
             <span>${pctB}% B</span>
           </span>`
        : '';

    return `
      <details class="${cardClasses}" ${shouldOpenByDefault ? 'open' : ''}>
        <summary class="decision-summary">
          <div class="decision-summary-left">
            <div class="decision-summary-meta">
              <span class="week-pill ${weekBadge.cls}">${escapeHtml(weekBadge.label)}</span>
              <span class="decision-date">${formatFullDate(dec.date)} · ${dec.totalVotes} odpovědí</span>
            </div>
            <h3 class="decision-title">${escapeHtml(dec.name)}</h3>
          </div>
          <div class="decision-summary-right">
            ${miniPollHtml}
            ${statusBadge}
            <span class="decision-chevron" aria-hidden="true">▾</span>
          </div>
        </summary>
        <div class="decision-body">
          ${descHtml}
          ${coachControlHtml}
          ${formHtml}
          <div class="decision-poll">
            <div class="poll-labels">
              <span>Možnost A: ${pctA} % (${dec.votesA})</span>
              <span>Možnost B: ${pctB} % (${dec.votesB})</span>
            </div>
            <div class="poll-bar">
              <div class="poll-bar-a" style="width: ${pctA}%"></div>
              <div class="poll-bar-b" style="width: ${pctB}%"></div>
            </div>
            ${answersListHtml}
          </div>
        </div>
      </details>
    `;
  };

  const currentWeekItems = decisions.filter((d) => (d.weekOffset ?? 0) === 0);
  const adjacentWeekItems = decisions.filter((d) => d.weekOffset === -1 || d.weekOffset === 1);
  const otherWeekItems = decisions.filter((d) => Math.abs(d.weekOffset ?? 0) > 1);

  const visibleCardsHtml = [...currentWeekItems, ...adjacentWeekItems].map(renderCard).join('');
  const emptyPrimaryHtml =
    currentWeekItems.length === 0 && adjacentWeekItems.length === 0
      ? '<p class="field-hint">V aktuálním, minulém ani příštím týdnu není žádná situace Rozhodování. Další najdeš níže po rozbalení.</p>'
      : '';

  const moreHtml =
    otherWeekItems.length > 0
      ? `
        <details class="decisions-more">
          <summary class="decisions-more-summary">
            <span>Zobrazit další situace z jiných týdnů (${otherWeekItems.length})</span>
            <span class="decision-chevron" aria-hidden="true">▾</span>
          </summary>
          <div class="decisions-more-list">
            ${otherWeekItems.map(renderCard).join('')}
          </div>
        </details>
      `
      : '';

  els.decisionsList.innerHTML = `${emptyPrimaryHtml}${visibleCardsHtml}${moreHtml}`;

  // Bind choice buttons & submit handlers
  els.decisionsList.querySelectorAll('.decision-form').forEach((form) => {
    const choiceInput = form.querySelector('input[name="choice"]');
    form.querySelectorAll('.choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        choiceInput.value = btn.dataset.choice;
        form.querySelectorAll('.choice-btn').forEach((b) => b.classList.toggle('is-selected', b === btn));
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activePlayer) return;
      const decisionKey = form.dataset.decisionKey;
      const dec = decisions.find((d) => d.key === decisionKey);
      const choice = choiceInput.value;
      const reason = form.querySelector('textarea[name="reason"]').value.trim();
      const syncBox = form.querySelector('input[name="syncToIntervals"]');
      const syncToIntervals = syncBox ? syncBox.checked : false;

      if (choice !== 'A' && choice !== 'B') {
        showToast('Vyber prosím Možnost A nebo Možnost B.');
        return;
      }
      if (!reason) {
        showToast('Napiš prosím krátké zdůvodnění své volby.');
        return;
      }

      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Odesílám…';

      try {
        const playerEvent = dec?.playerEvents?.[activePlayer.id] || {
          date: dec?.date,
          name: dec?.name,
          type: dec?.type || 'Other',
          moving_time: dec?.moving_time || 480,
        };
        const res = await apiFetch(
          `/api/rooms/${encodeURIComponent(state.roomCode)}/decisions/answer`,
          {
            method: 'POST',
            headers: activeCtx?.token ? { 'x-player-token': activeCtx.token } : {},
            body: JSON.stringify({
              decisionKey,
              playerId: activePlayer.id,
              choice,
              reason,
              syncToIntervals,
              eventMeta: playerEvent,
            }),
          }
        );

        state.revealedDecisions.add(decisionKey);
        await loadRaceSnapshot({ keepFrame: false });

        if (res.syncedToIntervals) {
          showToast(`Odpověď (${choice}) uložena a zapsána jako splněná do Intervals.icu!`);
        } else if (res.intervalsSyncError) {
          showToast(`Odpověď uložena v Aréně. Intervals.icu: ${res.intervalsSyncError}`);
        } else {
          showToast(`Odpověď (${choice}) uložena!`);
        }
      } catch (err) {
        showToast(err.message);
        submitBtn.disabled = false;
        submitBtn.textContent = 'Odeslat odpověď';
      }
    });
  });

  // Bind reveal buttons
  els.decisionsList.querySelectorAll('.reveal-answers-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.revealedDecisions.add(btn.dataset.decisionKey);
      renderDecisions();
    });
  });

  // Bind inline device login buttons
  els.decisionsList.querySelectorAll('.open-join-inline-btn').forEach((btn) => {
    btn.addEventListener('click', openJoinModal);
  });

  // Bind followed player identity selector (remembered on device)
  els.decisionsList.querySelectorAll('.decision-player-select').forEach((sel) => {
    sel.addEventListener('change', () => {
      saveFollowedIdentity(state.roomCode, sel.value);
      renderHeaderAndTotals();
      renderCurrentFrame();
      renderDecisions();
    });
  });
}

function formatPlanDayHeading(isoDate, todayIso) {
  if (isoDate === todayIso) return `Dnes · ${formatShortDate(isoDate)}`;
  const d = new Date(`${isoDate}T12:00:00`);
  const t = new Date(`${todayIso}T12:00:00`);
  const diffDays = Math.round((d - t) / 86400000);
  if (diffDays === 1) return `Zítra · ${formatShortDate(isoDate)}`;
  const days = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
  return `${days[d.getDay()]} · ${formatShortDate(isoDate)}`;
}

function renderTeamPlan() {
  const snap = state.snapshot;
  if (!snap || !els.teamPlanList) return;

  const todayIso = snap.config.newest;
  const allEvents = snap.teamPlan || [];
  const filtered =
    state.planLayer === 'all'
      ? allEvents
      : allEvents.filter((ev) => ev.layer === state.planLayer);

  if (filtered.length === 0) {
    els.teamPlanList.innerHTML =
      '<p class="field-hint">Zatím žádné naplánované tréninky v kalendáři Intervals.icu pro příštích 10 dní. Přidej si trénink do kalendáře na Intervals.icu a klikni na Synchronizovat.</p>';
    return;
  }

  const byDay = new Map();
  for (const ev of filtered) {
    if (!byDay.has(ev.date)) byDay.set(ev.date, []);
    byDay.get(ev.date).push(ev);
  }

  const layerNames = { water: 'Voda', cycling: 'Kolo', strength: 'Síla', running: 'Běh', nordic: 'Běžky', other: 'Ostatní' };
  const layerColors = { water: '#0284C7', cycling: '#EA580C', strength: '#B45309', running: '#C83E2B', nordic: '#0891B2', other: '#6B7280' };

  const normalizePlanKey = (name, layer) =>
    `${layer}:${String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()}`;

  els.teamPlanList.innerHTML = [...byDay.entries()]
    .map(([date, items]) => {
      const heading = formatPlanDayHeading(date, todayIso);
      const isToday = date === todayIso;

      // Group identical workouts on the same day into one card
      const groupedMap = new Map();
      for (const ev of items) {
        const gKey = normalizePlanKey(ev.name, ev.layer);
        if (!groupedMap.has(gKey)) {
          groupedMap.set(gKey, {
            name: ev.name,
            layer: ev.layer,
            hours: ev.hours,
            plannedLoad: ev.plannedLoad,
            rewardLoad: ev.rewardLoad,
            isRace: ev.isRace,
            members: [],
          });
        }
        const grp = groupedMap.get(gKey);
        if (ev.hours > grp.hours) grp.hours = ev.hours;
        if (ev.plannedLoad > grp.plannedLoad) grp.plannedLoad = ev.plannedLoad;
        if (ev.rewardLoad > grp.rewardLoad) grp.rewardLoad = ev.rewardLoad;
        if (ev.isRace) grp.isRace = true;
        if (!grp.members.some((m) => m.playerId === ev.playerId)) {
          grp.members.push({
            playerId: ev.playerId,
            playerName: ev.playerName,
            capNumber: ev.capNumber,
            color: ev.color,
            completed: Boolean(ev.completed),
          });
        }
      }

      const rowsHtml = [...groupedMap.values()]
        .map((grp) => {
          const totalCount = grp.members.length;
          const doneCount = grp.members.filter((m) => m.completed).length;
          const allDone = doneCount === totalCount;
          const rowClass = allDone ? 'is-done' : grp.isRace ? 'is-race' : '';
          const pillClass = allDone ? 'is-done' : grp.isRace ? 'is-race' : '';

          const pillText = allDone
            ? `✓ Splněno +${grp.rewardLoad} TSS`
            : doneCount > 0
              ? `✓ ${doneCount}/${totalCount} · +${grp.rewardLoad} TSS`
              : grp.isRace
                ? `ZÁVOD +${grp.rewardLoad} TSS`
                : `Quest +${grp.rewardLoad} TSS`;

          const timeText = grp.hours > 0 ? `${grp.hours} h` : 'Plán';
          const loadText = grp.plannedLoad > 0 ? ` · ~${grp.plannedLoad} TSS` : '';
          const singleMember = totalCount === 1 ? grp.members[0] : null;

          const membersChipsHtml =
            totalCount > 1
              ? `<div class="plan-members-chips">
                   ${grp.members
                     .map(
                       (m) => `
                       <button
                         type="button"
                         class="plan-member-chip ${m.completed ? 'is-done' : ''}"
                         data-player-id="${escapeHtml(m.playerId)}"
                         title="${escapeHtml(m.playerName)}${m.completed ? ' (splněno)' : ''}"
                       >
                         <span class="plan-member-dot" style="background: ${escapeHtml(m.color)}"></span>
                         <span>${escapeHtml(m.playerName)}${m.completed ? ' ✓' : ''}</span>
                       </button>
                     `
                     )
                     .join('')}
                 </div>`
              : '';

          return `
            <div class="plan-event-row ${rowClass} ${totalCount > 1 ? 'is-grouped' : ''}" ${singleMember ? `data-player-id="${escapeHtml(singleMember.playerId)}"` : ''}>
              ${
                singleMember
                  ? `<span class="plan-cap-sm" style="background: ${escapeHtml(singleMember.color)}">${escapeHtml(singleMember.capNumber)}</span>`
                  : `<span class="plan-group-badge">${totalCount}×</span>`
              }
              <div class="plan-event-main">
                <div class="plan-event-title">${escapeHtml(grp.name)}</div>
                <div class="plan-event-meta">
                  <span>${singleMember ? escapeHtml(singleMember.playerName) : `${totalCount} hráčů`}</span>
                  <span><span class="layer-dot-inline" style="background: ${layerColors[grp.layer] || '#94A3B8'}"></span> ${layerNames[grp.layer] || 'Sport'}</span>
                  <span>${timeText}${loadText}</span>
                </div>
                ${membersChipsHtml}
              </div>
              <span class="quest-reward-pill ${pillClass}">${pillText}</span>
            </div>
          `;
        })
        .join('');

      return `
        <div class="plan-day-group">
          <div class="plan-day-heading ${isToday ? 'is-today' : ''}">${escapeHtml(heading)}</div>
          ${rowsHtml}
        </div>
      `;
    })
    .join('');

  els.teamPlanList.querySelectorAll('.plan-event-row[data-player-id]').forEach((row) => {
    row.addEventListener('click', () => openPlayerDrawer(row.dataset.playerId));
  });
  els.teamPlanList.querySelectorAll('.plan-member-chip').forEach((chip) => {
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      openPlayerDrawer(chip.dataset.playerId);
    });
  });
}

function renderQuestsBoard() {
  const snap = state.snapshot;
  if (!snap || !els.questsBoard) return;

  const players = [...(snap.standings || [])].sort(
    (a, b) =>
      (b.questStats?.bonusLoad || 0) - (a.questStats?.bonusLoad || 0) ||
      (b.questStats?.completed || 0) - (a.questStats?.completed || 0)
  );

  if (players.length === 0) {
    els.questsBoard.innerHTML = '<p class="field-hint">Zatím žádní hráči v místnosti.</p>';
    return;
  }

  els.questsBoard.innerHTML = players
    .map((p) => {
      const qs = p.questStats || { completed: 0, total: 0, completionRate: 0, bonusLoad: 0 };
      const upcomingCount = (p.upcomingEvents || []).length;
      const pct = qs.total > 0 ? qs.completionRate : 0;

      return `
        <div class="quest-player-row" data-player-id="${escapeHtml(p.id)}">
          <div class="quest-player-head">
            <div class="quest-player-left">
              <span class="plan-cap-sm" style="background: ${escapeHtml(p.color)}">${escapeHtml(p.capNumber)}</span>
              <span class="quest-player-name">${escapeHtml(p.name)}</span>
            </div>
            <span class="quest-bonus-val">+${qs.bonusLoad} TSS bonus</span>
          </div>
          <div class="quest-progress-track">
            <div class="quest-progress-fill" style="width: ${pct}%"></div>
          </div>
          <div class="quest-sub-meta">
            <span>Splněno ${qs.completed} / ${qs.total} questů (${pct} %)</span>
            <span>V plánu: ${upcomingCount}</span>
          </div>
        </div>
      `;
    })
    .join('');

  els.questsBoard.querySelectorAll('.quest-player-row').forEach((row) => {
    row.addEventListener('click', () => openPlayerDrawer(row.dataset.playerId));
  });
}

// Replay Controls
function startReplay() {
  const frames = state.snapshot?.frames || [];
  if (frames.length <= 1) return;

  if (state.frameIndex >= frames.length - 1) {
    state.frameIndex = 0;
  }

  state.isPlaying = true;
  els.playReplayBtn.textContent = '⏸ Pozastavit';

  const step = () => {
    if (!state.isPlaying) return;
    renderCurrentFrame({ announceOvertakes: true });

    if (state.frameIndex >= frames.length - 1) {
      stopReplay();
      return;
    }

    state.frameIndex += 1;
    const baseMs = frames.length > 45 ? 190 : 320;
    state.playTimer = setTimeout(step, Math.round(baseMs / state.playSpeed));
  };

  step();
}

function stopReplay() {
  state.isPlaying = false;
  clearTimeout(state.playTimer);
  state.playTimer = null;
  els.playReplayBtn.textContent = '▶ Přehrát průběh';
}

// Player Telemetry Drawer
function openPlayerDrawer(playerId) {
  const player = state.snapshot?.standings.find((p) => p.id === playerId);
  if (!player) return;

  state.selectedPlayerId = playerId;
  renderCurrentFrame();

  els.drawerCapNumber.textContent = player.capNumber || '1';
  els.drawerCapNumber.style.background = player.color || '#0EA5E9';
  els.drawerPlayerName.textContent = player.name;
  els.drawerPlayerMeta.textContent = player.isDemo
    ? 'Ukázkový hráč (Demo tým)'
    : `${player.source === 'csv' ? 'CSV export' : 'Intervals.icu API'} · ${formatRelativeSync(player.lastSyncedAt)}`;

  const totalLoad = Math.max(1, player.layerStats.all.load);
  const layers = [
    { key: 'water', label: 'Kanoepolo & Kajak', color: '#0284C7' },
    { key: 'cycling', label: 'Cyklistika', color: '#EA580C' },
    { key: 'strength', label: 'Síla & Posilovna', color: '#B45309' },
    { key: 'running', label: 'Běh', color: '#C83E2B' },
    { key: 'nordic', label: 'Běžkování', color: '#0891B2' },
  ];

  const layerBarsHtml = layers
    .map((l) => {
      const st = player.layerStats[l.key] || { load: 0, time: 0, distance: 0, sessions: 0 };
      const pct = Math.min(100, Math.round((st.load / totalLoad) * 100));
      return `
        <div class="layer-bar-row">
          <div class="layer-bar-head">
            <span>${l.label}</span>
            <strong>${st.load} TSS · ${st.time} h · ${st.distance} km</strong>
          </div>
          <div class="layer-bar-track">
            <div class="layer-bar-fill" style="width: ${pct}%; background: ${l.color}"></div>
          </div>
        </div>
      `;
    })
    .join('');

  const workoutsHtml =
    player.recentWorkouts.length > 0
      ? player.recentWorkouts
          .map(
            (w) => `
          <li class="workout-item">
            <div>
              <div class="workout-name">${escapeHtml(w.name)}</div>
              <div class="workout-sub">${formatFullDate(w.date)} · ${w.hours} h${w.km > 0 ? ` · ${w.km} km` : ''}</div>
            </div>
            <span class="workout-load">${w.load} TSS</span>
          </li>
        `
          )
          .join('')
      : '<li class="overtake-item">Žádné tréninky v této vrstvě za vybrané období.</li>';

  const qs = player.questStats || { completed: 0, total: 0, completionRate: 0, bonusLoad: 0 };
  const upcomingHtml =
    (player.upcomingEvents || []).length > 0
      ? player.upcomingEvents
          .slice(0, 5)
          .map(
            (ev) => `
          <li class="workout-item">
            <div>
              <div class="workout-name">${escapeHtml(ev.name)}</div>
              <div class="workout-sub">${formatFullDate(ev.date)}${ev.hours > 0 ? ` · ${ev.hours} h` : ''}</div>
            </div>
            <span class="quest-reward-pill ${ev.completed ? 'is-done' : ev.isRace ? 'is-race' : ''}">
              ${ev.completed ? '✓ Splněno' : `+${ev.rewardLoad} TSS`}
            </span>
          </li>
        `
          )
          .join('')
      : '<li class="overtake-item">Žádné naplánované tréninky na příštích 10 dní.</li>';

  const stravaNote =
    player.omittedStravaCount > 0
      ? `<p class="field-hint">Pozn.: ${player.omittedStravaCount} aktivit ze Stravy nebylo vráceno přes API (omezení Stravy). Pro kompletní data lze nahrát CSV export.</p>`
      : '';

  els.drawerBody.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-box">
        <span class="kpi-label">Kondice (CTL)</span>
        <strong class="kpi-value">${player.wellness?.ctl ?? 0}</strong>
      </div>
      <div class="kpi-box">
        <span class="kpi-label">Questy (${qs.completionRate} %)</span>
        <strong class="kpi-value">${qs.completed}/${qs.total}</strong>
      </div>
      <div class="kpi-box">
        <span class="kpi-label">Quest bonus</span>
        <strong class="kpi-value" style="color:#15803d">+${qs.bonusLoad} TSS</strong>
      </div>
    </div>

    <div>
      <h3>Rozdělení podle vrstev (${escapeHtml(state.snapshot.config.periodLabel)})</h3>
      <div class="layer-breakdown">${layerBarsHtml}</div>
    </div>

    <div>
      <h3>Nadcházející plán &amp; Questy</h3>
      <ul class="workout-list">${upcomingHtml}</ul>
    </div>

    <div>
      <h3>Poslední tréninky ve vrstvě</h3>
      <ul class="workout-list">${workoutsHtml}</ul>
    </div>
    ${stravaNote}
  `;

  const savedToken = getSavedPlayerToken(state.roomCode, player.id);
  const roomAdminToken = getRoomAdminToken(state.roomCode);
  const canDelete = !player.isDemo && (Boolean(savedToken) || Boolean(roomAdminToken));

  els.drawerFooter.innerHTML = `
    <span class="field-hint">
      ${savedToken ? 'Tvůj připojený účet' : `Pořadí #${player.rank} · Série ${player.streak} dnů`}
    </span>
    <div class="drawer-footer-actions">
      ${
        canDelete
          ? '<button type="button" class="btn btn-ghost btn-sm" id="hidePlayerBtn" title="Dočasně skrýt ze závodu (lze zobrazit zpět)">Skrýt hráče</button>'
          : ''
      }
      ${
        canDelete
          ? '<button type="button" class="btn btn-danger btn-sm" id="leaveRaceBtn" title="Trvale smazat z této stránky (v Intervals.icu se nic nezmění)">Smazat z místnosti</button>'
          : ''
      }
    </div>
  `;

  const hideBtn = document.getElementById('hidePlayerBtn');
  if (hideBtn) {
    hideBtn.addEventListener('click', async () => {
      hideBtn.disabled = true;
      try {
        const headers = {};
        if (savedToken) headers['x-player-token'] = savedToken;
        if (roomAdminToken) headers['x-room-admin-token'] = roomAdminToken;
        await apiFetch(
          `/api/rooms/${encodeURIComponent(state.roomCode)}/players/${encodeURIComponent(player.id)}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ hidden: true }),
          }
        );
        closePlayerDrawer();
        showToast(`Hráč „${player.name}“ byl skryt. Kdykoliv ho lze znovu zobrazit.`);
        await loadRaceSnapshot();
      } catch (err) {
        showToast(err.message);
        hideBtn.disabled = false;
      }
    });
  }

  const leaveBtn = document.getElementById('leaveRaceBtn');
  if (leaveBtn) {
    leaveBtn.addEventListener('click', async () => {
      if (
        !window.confirm(
          `Opravdu trvale smazat hráče „${player.name}“ z této místnosti? Ostatní hráči ho už nebudou moct zobrazit zpět.\n\n(Smazání platí jen na této stránce – v Intervals.icu se nic nezmění.)`
        )
      ) {
        return;
      }
      leaveBtn.disabled = true;
      try {
        const headers = {};
        if (savedToken) headers['x-player-token'] = savedToken;
        if (roomAdminToken) headers['x-room-admin-token'] = roomAdminToken;
        await apiFetch(
          `/api/rooms/${encodeURIComponent(state.roomCode)}/players/${encodeURIComponent(player.id)}`,
          {
            method: 'DELETE',
            headers,
          }
        );
        removeSavedPlayerToken(state.roomCode, player.id);
        closePlayerDrawer();
        showToast(`Hráč „${player.name}“ byl trvale smazán z místnosti.`);
        await loadRaceSnapshot();
      } catch (err) {
        showToast(err.message);
        leaveBtn.disabled = false;
      }
    });
  }

  els.playerDrawerBackdrop.hidden = false;
}

function closePlayerDrawer() {
  els.playerDrawerBackdrop.hidden = true;
  state.selectedPlayerId = null;
  renderCurrentFrame();
}

// Join Modal
function initColorPicker() {
  els.colorPickerRow.innerHTML = COLOR_OPTIONS.map(
    (c, idx) => `
    <button
      type="button"
      class="color-swatch-btn ${idx === 0 ? 'is-selected' : ''}"
      style="background: ${c}"
      data-color="${c}"
      aria-label="Barva ${c}"
    ></button>
  `
  ).join('');

  els.colorPickerRow.querySelectorAll('.color-swatch-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.joinColor = btn.dataset.color;
      els.colorPickerRow
        .querySelectorAll('.color-swatch-btn')
        .forEach((b) => b.classList.toggle('is-selected', b === btn));
    });
  });
}

function openJoinModal() {
  els.joinError.hidden = true;
  els.joinModalBackdrop.hidden = false;
}

function closeJoinModal() {
  els.joinModalBackdrop.hidden = true;
}

// Room Modal
async function openRoomModal({ focusCreate = false } = {}) {
  els.roomError.hidden = true;
  els.roomModalBackdrop.hidden = false;
  if (focusCreate && els.newRoomName) {
    requestAnimationFrame(() => {
      els.newRoomName.scrollIntoView({ behavior: 'smooth', block: 'center' });
      els.newRoomName.focus();
    });
  }
  try {
    const known = getKnownRoomCodes();
    const roomsUrl =
      known.length > 0 ? `/api/rooms?codes=${encodeURIComponent(known.join(','))}` : '/api/rooms';
    const data = await apiFetch(roomsUrl);
    els.roomList.innerHTML = data.rooms
      .map((r) => {
        const hiddenInfo = r.hiddenCount > 0 ? ` · ${r.hiddenCount} skrytých` : '';
        const adminToken = getRoomAdminToken(r.code);
        const isAdmin = !r.isDemo && Boolean(adminToken);
        const canDelete = !r.isDemo && isAdmin;
        const canUnlockAdmin = !r.isDemo && !isAdmin && r.hasTeamApiKey;
        const adminBadge = isAdmin ? '<span class="admin-inline-badge">👑 Správce</span>' : '';

        const manageBtnHtml = isAdmin
          ? `<button
               type="button"
               class="btn btn-ghost btn-sm open-room-admin-btn"
               data-room-code="${escapeHtml(r.code)}"
               title="Spravovat hráče a místnost"
             >
               Správa
             </button>`
          : canUnlockAdmin
            ? `<button
                 type="button"
                 class="btn btn-ghost btn-sm unlock-room-admin-btn"
                 data-room-code="${escapeHtml(r.code)}"
                 title="Přihlásit se jako správce přes API klíč"
               >
                 🔑 Správce
               </button>`
            : '';

        const deleteBtnHtml = canDelete
          ? `<button
               type="button"
               class="btn btn-danger btn-sm delete-room-btn"
               data-room-code="${escapeHtml(r.code)}"
               data-room-name="${escapeHtml(r.name)}"
               title="Trvale smazat místnost z webu"
             >
               Smazat
             </button>`
          : '';
        return `
          <li class="room-list-item ${r.code === state.roomCode ? 'is-current' : ''}" data-room-code="${escapeHtml(r.code)}">
            <div>
              <strong>${escapeHtml(r.name)} ${adminBadge}</strong>
              <div class="workout-sub">${r.playerCount} hráčů${hiddenInfo}${r.isDemo ? ' · Ukázková liga' : ''}</div>
            </div>
            <div class="room-list-right">
              <span class="room-pill-code">${escapeHtml(r.code)}</span>
              ${manageBtnHtml}
              ${deleteBtnHtml}
            </div>
          </li>
        `;
      })
      .join('');

    els.roomList.querySelectorAll('.room-list-item').forEach((item) => {
      item.addEventListener('click', () => {
        els.roomModalBackdrop.hidden = true;
        enterRoom(item.dataset.roomCode);
      });
    });

    els.roomList.querySelectorAll('.open-room-admin-btn, .unlock-room-admin-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const code = btn.dataset.roomCode;
        els.roomModalBackdrop.hidden = true;
        if (state.viewMode === 'welcome' || state.roomCode !== code) {
          await enterRoom(code);
        }
        openAdminModal();
      });
    });

    els.roomList.querySelectorAll('.delete-room-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const code = btn.dataset.roomCode;
        const name = btn.dataset.roomName || code;
        if (
          !window.confirm(
            `Opravdu trvale smazat místnost „${name}“ (${code}) včetně všech uložených dat na této stránce?\n\n(V Intervals.icu se nic nezmění.)`
          )
        ) {
          return;
        }
        btn.disabled = true;
        try {
          const headers = {};
          const adminToken = getRoomAdminToken(code);
          if (adminToken) headers['x-room-admin-token'] = adminToken;
          await apiFetch(`/api/rooms/${encodeURIComponent(code)}`, {
            method: 'DELETE',
            headers,
          });
          removeRoomAdminToken(code);
          forgetKnownRoom(code);
          showToast(`Místnost „${name}“ byla smazána.`);
          if (state.roomCode === code) {
            state.roomCode = 'DEMO-POLO';
            await loadRaceSnapshot();
          }
          await openRoomModal();
        } catch (err) {
          els.roomError.textContent = err.message;
          els.roomError.hidden = false;
          btn.disabled = false;
        }
      });
    });
  } catch (err) {
    els.roomError.textContent = err.message;
    els.roomError.hidden = false;
  }
}

// Device Identity Modal ("Kdo jsi v této místnosti?")
function maybePromptDeviceIdentity() {
  const snap = state.snapshot;
  if (!snap || snap.room.isDemo) return;
  if (!Array.isArray(snap.standings) || snap.standings.length === 0) return;
  if (getResolvedDevicePlayer()) return;
  if (hasDismissedIdentityPrompt(snap.room.code)) return;
  // Don't interrupt if another modal is already open
  if (
    !els.roomModalBackdrop.hidden ||
    !els.joinModalBackdrop.hidden ||
    (els.adminModalBackdrop && !els.adminModalBackdrop.hidden)
  ) {
    return;
  }
  openIdentityModal();
}

function openIdentityModal() {
  const snap = state.snapshot;
  if (!snap || !els.identityModalBackdrop || !els.identityPickerList) return;

  const currentMe = getResolvedDevicePlayer();
  const players = snap.standings || [];

  els.identityPickerList.innerHTML =
    players.length > 0
      ? players
          .map((p) => {
            const isSelected = currentMe && currentMe.id === p.id;
            return `
              <button
                type="button"
                class="identity-option-btn ${isSelected ? 'is-selected' : ''}"
                data-player-id="${escapeHtml(p.id)}"
                data-player-name="${escapeHtml(p.name)}"
              >
                <span class="cap-chip" style="background: ${escapeHtml(p.color || '#0EA5E9')}">${escapeHtml(p.capNumber || '1')}</span>
                <span class="identity-option-name">${escapeHtml(p.name)}</span>
                ${isSelected ? '<span class="me-pill">Vybráno</span>' : '<span class="identity-option-arrow">→</span>'}
              </button>
            `;
          })
          .join('')
      : '<p class="field-hint">V místnosti zatím nejsou žádní viditelní hráči.</p>';

  els.identityPickerList.querySelectorAll('.identity-option-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.playerId;
      const pname = btn.dataset.playerName || 'Hráč';
      saveFollowedIdentity(state.roomCode, pid);
      closeIdentityModal();
      renderHeaderAndTotals();
      renderCurrentFrame();
      renderDecisions();
      showToast(`Nastaveno pro toto zařízení: ${pname}. U Rozhodování se teď nabídneš automaticky.`);
    });
  });

  if (els.openAdminFromIdentityBtn) {
    const isAdmin = Boolean(getRoomAdminToken(snap.room.code));
    const showAdminLink = !snap.room.isDemo && (isAdmin || snap.room.hasTeamApiKey);
    els.openAdminFromIdentityBtn.hidden = !showAdminLink;
    els.openAdminFromIdentityBtn.textContent = isAdmin
      ? '👑 Správa místnosti'
      : '👑 Jsem správce místnosti';
  }

  els.identityModalBackdrop.hidden = false;
}

function closeIdentityModal() {
  if (els.identityModalBackdrop) els.identityModalBackdrop.hidden = true;
}

// Room Admin Management Modal
let adminLoadedFollowed = [];

function openAdminModal() {
  const snap = state.snapshot;
  if (!snap || snap.room.isDemo || !els.adminModalBackdrop) return;

  const adminToken = getRoomAdminToken(snap.room.code);
  if (els.adminUnlockError) els.adminUnlockError.hidden = true;
  if (els.adminPanelError) els.adminPanelError.hidden = true;
  if (els.adminFollowedWrap) els.adminFollowedWrap.hidden = true;
  adminLoadedFollowed = [];

  if (adminToken) {
    if (els.adminModalTitle) els.adminModalTitle.textContent = `👑 Správce · ${snap.room.name}`;
    if (els.adminUnlockForm) els.adminUnlockForm.hidden = true;
    if (els.adminPanelBody) els.adminPanelBody.hidden = false;
    renderAdminPlayersList();
  } else {
    if (els.adminModalTitle) els.adminModalTitle.textContent = `🔑 Přihlášení správce · ${snap.room.name}`;
    if (els.adminUnlockForm) els.adminUnlockForm.hidden = false;
    if (els.adminPanelBody) els.adminPanelBody.hidden = true;
    if (els.adminUnlockApiKey) els.adminUnlockApiKey.value = '';
  }

  els.adminModalBackdrop.hidden = false;
}

function closeAdminModal() {
  if (els.adminModalBackdrop) els.adminModalBackdrop.hidden = true;
}

function renderAdminPlayersList() {
  const snap = state.snapshot;
  if (!snap || !els.adminPlayersList) return;

  const visible = (snap.standings || []).map((p) => ({ ...p, hidden: false }));
  const hidden = (snap.hiddenPlayers || []).map((p) => ({ ...p, hidden: true }));
  const all = [...visible, ...hidden];

  if (all.length === 0) {
    els.adminPlayersList.innerHTML =
      '<li class="overtake-item"><span>V místnosti zatím nejsou žádní hráči. Načti sledované výše.</span></li>';
    return;
  }

  els.adminPlayersList.innerHTML = all
    .map(
      (p) => `
      <li class="admin-player-row ${p.hidden ? 'is-hidden' : ''}">
        <div class="admin-player-info">
          <span class="cap-chip" style="background: ${escapeHtml(p.color || '#0EA5E9')}">${escapeHtml(p.capNumber || '1')}</span>
          <div>
            <strong>${escapeHtml(p.name)}</strong>
            <div class="workout-sub">${p.hidden ? 'Skrytý v závodě' : 'Viditelný v závodě'}</div>
          </div>
        </div>
        <div class="admin-player-actions">
          <button
            type="button"
            class="btn btn-ghost btn-sm admin-toggle-hide-btn"
            data-player-id="${escapeHtml(p.id)}"
            data-player-name="${escapeHtml(p.name)}"
            data-next-hidden="${p.hidden ? 'false' : 'true'}"
          >
            ${p.hidden ? 'Zobrazit' : 'Skrýt'}
          </button>
          <button
            type="button"
            class="btn btn-danger btn-sm admin-delete-player-btn"
            data-player-id="${escapeHtml(p.id)}"
            data-player-name="${escapeHtml(p.name)}"
          >
            Smazat
          </button>
        </div>
      </li>
    `
    )
    .join('');

  els.adminPlayersList.querySelectorAll('.admin-toggle-hide-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pid = btn.dataset.playerId;
      const pname = btn.dataset.playerName || 'Hráč';
      const nextHidden = btn.dataset.nextHidden === 'true';
      btn.disabled = true;
      try {
        const headers = {};
        const adminToken = getRoomAdminToken(state.roomCode);
        const savedToken = getSavedPlayerToken(state.roomCode, pid);
        if (adminToken) headers['x-room-admin-token'] = adminToken;
        if (savedToken) headers['x-player-token'] = savedToken;
        await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/players/${encodeURIComponent(pid)}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ hidden: nextHidden }),
        });
        await loadRaceSnapshot({ keepFrame: true });
        renderAdminPlayersList();
        showToast(nextHidden ? `Hráč „${pname}“ byl skryt.` : `Hráč „${pname}“ je opět viditelný.`);
      } catch (err) {
        if (els.adminPanelError) {
          els.adminPanelError.textContent = err.message;
          els.adminPanelError.hidden = false;
        }
        btn.disabled = false;
      }
    });
  });

  els.adminPlayersList.querySelectorAll('.admin-delete-player-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pid = btn.dataset.playerId;
      const pname = btn.dataset.playerName || 'hráče';
      if (
        !window.confirm(
          `Opravdu trvale smazat hráče „${pname}“ z místnosti? Ostatní hráči ho už nebudou moct zobrazit zpět.\n\n(Smazání platí jen na této stránce – v Intervals.icu se nic nezmění.)`
        )
      ) {
        return;
      }
      btn.disabled = true;
      try {
        const headers = {};
        const adminToken = getRoomAdminToken(state.roomCode);
        const savedToken = getSavedPlayerToken(state.roomCode, pid);
        if (adminToken) headers['x-room-admin-token'] = adminToken;
        if (savedToken) headers['x-player-token'] = savedToken;
        await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/players/${encodeURIComponent(pid)}`, {
          method: 'DELETE',
          headers,
        });
        removeSavedPlayerToken(state.roomCode, pid);
        await loadRaceSnapshot({ keepFrame: true });
        renderAdminPlayersList();
        showToast(`Hráč „${pname}“ byl trvale smazán z místnosti.`);
      } catch (err) {
        if (els.adminPanelError) {
          els.adminPanelError.textContent = err.message;
          els.adminPanelError.hidden = false;
        }
        btn.disabled = false;
      }
    });
  });
}

function renderAdminFollowedList() {
  if (!els.adminFollowedWrap || !els.adminFollowedList || !els.adminFollowedCount) return;
  if (adminLoadedFollowed.length === 0) {
    els.adminFollowedWrap.hidden = true;
    els.adminFollowedList.innerHTML = '';
    return;
  }

  const addableCount = adminLoadedFollowed.filter((a) => !a.inRoom || a.hidden).length;
  els.adminFollowedWrap.hidden = false;
  els.adminFollowedCount.textContent = `${adminLoadedFollowed.length} sledovaných (${addableCount} lze přidat)`;
  els.adminFollowedList.innerHTML = adminLoadedFollowed
    .map((a) => {
      const alreadyVisible = a.inRoom && !a.hidden;
      const statusTag = alreadyVisible
        ? '<span class="followed-status-tag">V místnosti</span>'
        : a.hidden
          ? '<span class="followed-status-tag is-warn">Skrytý</span>'
          : '<span class="followed-status-tag is-new">Nový</span>';
      return `
        <label class="followed-athlete-item ${alreadyVisible ? 'is-in-room' : ''}">
          <input
            type="checkbox"
            name="adminFollowedAthlete"
            value="${escapeHtml(a.athleteId)}"
            data-name="${escapeHtml(a.name)}"
            ${alreadyVisible ? 'disabled' : 'checked'}
          />
          <span class="followed-athlete-name">${escapeHtml(a.name)}</span>
          ${statusTag}
        </label>
      `;
    })
    .join('');
}

// Event Listeners
const dropdownCloseTimers = new WeakMap();

function setAnimatedDropdownOpen(menuEl, btnEl, open, { onBeforeOpen } = {}) {
  if (!menuEl) return;
  const existingTimer = dropdownCloseTimers.get(menuEl);
  if (existingTimer) {
    clearTimeout(existingTimer);
    dropdownCloseTimers.delete(menuEl);
  }
  if (btnEl) btnEl.setAttribute('aria-expanded', String(Boolean(open)));

  if (open) {
    menuEl.hidden = false;
    if (typeof onBeforeOpen === 'function') onBeforeOpen();
    requestAnimationFrame(() => {
      menuEl.classList.add('is-open');
    });
  } else {
    menuEl.classList.remove('is-open');
    const timer = setTimeout(() => {
      if (!menuEl.classList.contains('is-open')) {
        menuEl.hidden = true;
      }
      dropdownCloseTimers.delete(menuEl);
    }, 190);
    dropdownCloseTimers.set(menuEl, timer);
  }
}

function isDropdownOpen(menuEl) {
  return Boolean(menuEl && !menuEl.hidden && menuEl.classList.contains('is-open'));
}

function closeHeaderMenu() {
  setAnimatedDropdownOpen(els.headerMenuDropdown, els.headerMenuBtn, false);
}

function positionHeaderMenuDropdown() {
  if (!els.headerMenuDropdown || !els.headerMenuWrap || els.headerMenuDropdown.hidden) return;
  const dd = els.headerMenuDropdown;
  const wrapRect = els.headerMenuWrap.getBoundingClientRect();
  const vw = window.innerWidth;
  const margin = 12;

  // Reset inline overrides before measuring natural width
  dd.style.left = '';
  dd.style.right = '';
  const ddWidth = Math.min(dd.offsetWidth || 272, vw - margin * 2);

  // Prefer right-aligned (desktop) when it fits inside the left margin
  if (wrapRect.right - ddWidth >= margin) {
    dd.style.right = '0';
    dd.style.left = 'auto';
  } else if (wrapRect.left + ddWidth <= vw - margin) {
    // Fits left-aligned (typical when button wraps to left side on mobile)
    dd.style.left = '0';
    dd.style.right = 'auto';
  } else {
    // Clamp cleanly to viewport margins
    dd.style.left = `${Math.round(margin - wrapRect.left)}px`;
    dd.style.right = 'auto';
  }
}

if (els.headerMenuBtn && els.headerMenuDropdown) {
  els.headerMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !isDropdownOpen(els.headerMenuDropdown);
    setAnimatedDropdownOpen(els.headerMenuDropdown, els.headerMenuBtn, open, {
      onBeforeOpen: positionHeaderMenuDropdown,
    });
  });

  els.headerMenuDropdown.addEventListener('click', () => {
    closeHeaderMenu();
  });

  document.addEventListener('click', (e) => {
    if (els.headerMenuWrap && !els.headerMenuWrap.contains(e.target)) {
      closeHeaderMenu();
    }
  });

  window.addEventListener('resize', () => {
    if (isDropdownOpen(els.headerMenuDropdown)) {
      positionHeaderMenuDropdown();
    }
  });
}

function switchMainTab(tabName) {
  const valid = ['race', 'stats', 'map', 'decisions', 'plan'].includes(tabName) ? tabName : 'race';
  if (valid !== 'map' && gpsMapView.isFullscreen) {
    gpsMapView.setFullscreen(false);
  }
  state.activeTab = valid;

  els.mainNavTabs.forEach((btn) => {
    const active = btn.dataset.mainTab === valid;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  if (els.viewRace) els.viewRace.hidden = valid !== 'race';
  if (els.viewStats) els.viewStats.hidden = valid !== 'stats';
  if (els.viewMap) els.viewMap.hidden = valid !== 'map';
  if (els.viewDecisions) els.viewDecisions.hidden = valid !== 'decisions';
  if (els.viewPlan) els.viewPlan.hidden = valid !== 'plan';

  if (valid === 'race' && state.snapshot) {
    requestAnimationFrame(() => renderCurrentFrame());
  } else if (valid === 'stats' && state.snapshot) {
    statsView.update(state.snapshot);
  } else if (valid === 'map') {
    gpsMapView.load({ autoFit: !gpsMapView.hasFittedOnce }).then(() => gpsMapView.invalidateSize());
  }
}

els.mainNavTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    switchMainTab(tab.dataset.mainTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
});

function setLayerDropdownOpen(open) {
  setAnimatedDropdownOpen(els.layerDropdownMenu, els.layerDropdownBtn, open);
}

function switchLayer(targetLayer) {
  state.layer = targetLayer;
  els.layerTabs.forEach((t) => {
    const active = t.dataset.layer === targetLayer;
    t.classList.toggle('is-active', active);
    t.setAttribute('aria-selected', String(active));
  });
  if (els.layerDropdownLabel) {
    els.layerDropdownLabel.textContent = LAYER_LABELS[targetLayer] || 'Celkový závod';
  }
  if (els.layerDropdownSwatch) {
    els.layerDropdownSwatch.style.setProperty('--swatch', LAYER_ACCENTS[targetLayer] || LAYER_ACCENTS.all);
  }
  if (els.statsLayerSelect) {
    els.statsLayerSelect.value = targetLayer;
  }
  if (els.mapLayerSelect) {
    els.mapLayerSelect.value = targetLayer;
  }
  setLayerDropdownOpen(false);
  loadRaceSnapshot();
}

function switchPeriod(targetPeriod) {
  state.period = targetPeriod;
  els.periodBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.period === targetPeriod));
  if (els.statsPeriodBtns) {
    els.statsPeriodBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.period === targetPeriod));
  }
  if (els.mapPeriodBtns) {
    els.mapPeriodBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.period === targetPeriod));
  }
  loadRaceSnapshot();
}

if (els.layerDropdownBtn && els.layerDropdownMenu) {
  els.layerDropdownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setLayerDropdownOpen(!isDropdownOpen(els.layerDropdownMenu));
  });

  document.addEventListener('click', (e) => {
    if (isDropdownOpen(els.layerDropdownMenu) && els.layerDropdown && !els.layerDropdown.contains(e.target)) {
      setLayerDropdownOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isDropdownOpen(els.layerDropdownMenu)) {
      setLayerDropdownOpen(false);
      els.layerDropdownBtn.focus();
    }
  });
}

els.layerTabs.forEach((tab) => {
  tab.addEventListener('click', () => switchLayer(tab.dataset.layer));
});

if (els.statsLayerSelect) {
  els.statsLayerSelect.addEventListener('change', () => {
    switchLayer(els.statsLayerSelect.value);
  });
}

if (els.mapLayerSelect) {
  els.mapLayerSelect.addEventListener('change', () => {
    switchLayer(els.mapLayerSelect.value);
  });
}

if (els.planFilterSelect) {
  els.planFilterSelect.addEventListener('change', () => {
    state.planLayer = els.planFilterSelect.value;
    renderTeamPlan();
  });
}

if (els.jumpToAllLayerBtn) {
  els.jumpToAllLayerBtn.addEventListener('click', () => {
    switchMainTab('race');
    switchLayer('all');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

els.periodBtns.forEach((btn) => {
  btn.addEventListener('click', () => switchPeriod(btn.dataset.period));
});

if (els.statsPeriodBtns) {
  els.statsPeriodBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchPeriod(btn.dataset.period));
  });
}

if (els.mapPeriodBtns) {
  els.mapPeriodBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchPeriod(btn.dataset.period));
  });
}

els.metricSelect.addEventListener('change', () => {
  state.metric = els.metricSelect.value;
  loadRaceSnapshot();
});

els.playReplayBtn.addEventListener('click', () => {
  if (state.isPlaying) stopReplay();
  else startReplay();
});

els.speedToggleBtn.addEventListener('click', () => {
  state.playSpeed = state.playSpeed === 1 ? 2 : state.playSpeed === 2 ? 4 : 1;
  els.speedToggleBtn.textContent = `${state.playSpeed}×`;
});

els.timelineSlider.addEventListener('input', () => {
  stopReplay();
  state.frameIndex = Number(els.timelineSlider.value);
  renderCurrentFrame();
});

els.syncRoomBtn.addEventListener('click', async () => {
  const code = state.roomCode;
  els.syncRoomBtn.disabled = true;
  els.syncDot.classList.add('is-syncing');
  if (els.lastSyncedLabel) els.lastSyncedLabel.textContent = 'Synchronizuji…';
  try {
    const res = await syncRoomInBatches(code, {
      onProgress: (done, total) => {
        if (els.lastSyncedLabel && state.roomCode === code) {
          els.lastSyncedLabel.textContent = `Synchronizuji ${done}/${total}…`;
        }
      },
    });
    await loadRaceSnapshot({ keepFrame: false });
    if (res.syncedCount > 0) {
      const warnSuffix =
        res.failedBatches > 0 ? ' (část dávek se nepodařila, zkus sync znovu)' : '';
      showToast(
        `Synchronizováno (${res.syncedCount} účtů): ${res.totalActivities ?? 0} tréninků, ${res.totalEvents ?? 0} plánů, ${res.totalDecisions ?? 0} Rozhodování.${warnSuffix}`
      );
    } else {
      showToast('V místnosti zatím nejsou žádní hráči připojení přes API (pouze demo / CSV).');
    }
  } catch (err) {
    showToast(err.message);
  } finally {
    els.syncRoomBtn.disabled = false;
    els.syncDot.classList.remove('is-syncing');
    if (state.snapshot) renderHeaderAndTotals();
  }
});

function openInviteModal() {
  if (!els.inviteModalBackdrop) return;
  const url = `${window.location.origin}/?room=${encodeURIComponent(state.roomCode)}`;
  if (els.inviteRoomCodeBadge) els.inviteRoomCodeBadge.textContent = state.roomCode;
  if (els.inviteRoomCodeInline) els.inviteRoomCodeInline.textContent = state.roomCode;
  if (els.inviteRoomUrlInput) els.inviteRoomUrlInput.value = url;
  els.inviteModalBackdrop.hidden = false;
}

function closeInviteModal() {
  if (els.inviteModalBackdrop) els.inviteModalBackdrop.hidden = true;
}

els.copyInviteBtn.addEventListener('click', openInviteModal);

if (els.closeInviteModalBtn) {
  els.closeInviteModalBtn.addEventListener('click', closeInviteModal);
}
if (els.inviteModalBackdrop) {
  els.inviteModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.inviteModalBackdrop) closeInviteModal();
  });
}
if (els.inviteCopyLinkBtn) {
  els.inviteCopyLinkBtn.addEventListener('click', async () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(state.roomCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`Odkaz do místnosti ${state.roomCode} zkopírován!`);
    } catch {
      if (els.inviteRoomUrlInput) {
        els.inviteRoomUrlInput.select();
      }
      showToast(`Sdílej kód místnosti: ${state.roomCode}`);
    }
  });
}

els.openJoinBtn.addEventListener('click', openJoinModal);
els.emptyJoinBtn.addEventListener('click', openJoinModal);
els.closeJoinModalBtn.addEventListener('click', closeJoinModal);
els.cancelJoinBtn.addEventListener('click', closeJoinModal);
els.joinModalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.joinModalBackdrop) closeJoinModal();
});

els.joinTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.joinMode = tab.dataset.joinMode;
    els.joinTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    els.apiFieldsSection.hidden = state.joinMode !== 'api';
    els.csvFieldsSection.hidden = state.joinMode !== 'csv';
    els.joinError.hidden = true;
  });
});

els.joinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.joinError.hidden = true;
  els.submitJoinBtn.disabled = true;
  els.submitJoinBtn.textContent = 'Připojuji a stahuji data…';

  try {
    const payload = {
      mode: state.joinMode,
      name: els.joinName.value.trim(),
      capNumber: els.joinCap.value.trim() || '1',
      color: state.joinColor,
    };

    if (state.joinMode === 'api') {
      payload.athleteId = els.joinAthleteId.value.trim() || '0';
      payload.apiKey = els.joinApiKey.value.trim();
      if (!payload.apiKey) {
        throw new Error('Zadej prosím svůj Intervals.icu API klíč.');
      }
    } else {
      const file = els.joinCsvFile.files?.[0];
      if (!file) {
        throw new Error('Vyber prosím CSV soubor stažený z Intervals.icu.');
      }
      if (!payload.name) {
        throw new Error('Zadej prosím své jméno nebo přezdívku.');
      }
      payload.csvText = await file.text();
    }

    const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/join`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    savePlayerToken(state.roomCode, res.player.id, res.playerToken);
    els.joinApiKey.value = '';
    closeJoinModal();
    await loadRaceSnapshot();

    const stravaInfo =
      res.player.omittedStravaCount > 0
        ? ` (${res.player.omittedStravaCount} ze Stravy přeskočeno)`
        : '';
    showToast(`Vítej na startu, ${res.player.name}! Načteno ${res.player.activityCount} tréninků${stravaInfo}.`);
  } catch (err) {
    els.joinError.textContent = err.message;
    els.joinError.hidden = false;
  } finally {
    els.submitJoinBtn.disabled = false;
    els.submitJoinBtn.textContent = 'Připojit a vyrazit na trať';
  }
});

els.roomSwitchBtn.addEventListener('click', openRoomModal);
els.closeRoomModalBtn.addEventListener('click', () => {
  els.roomModalBackdrop.hidden = true;
});
els.roomModalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.roomModalBackdrop) els.roomModalBackdrop.hidden = true;
});

els.enterCodeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = els.enterRoomCodeInput.value.trim().toUpperCase();
  if (!code) return;
  els.roomError.hidden = true;
  try {
    await apiFetch(`/api/rooms/${encodeURIComponent(code)}/race`);
    els.roomModalBackdrop.hidden = true;
    els.enterRoomCodeInput.value = '';
    await enterRoom(code);
  } catch (err) {
    els.roomError.textContent = err.message;
    els.roomError.hidden = false;
  }
});

let loadedFollowedAthletes = [];

function renderFollowedPicker() {
  if (!els.followedPickerWrap || !els.followedAthletesList) return;
  if (loadedFollowedAthletes.length === 0) {
    els.followedPickerWrap.hidden = true;
    return;
  }
  els.followedPickerWrap.hidden = false;
  els.followedCountLabel.textContent = `Vyber hráče (${loadedFollowedAthletes.length} nalezeno)`;
  els.followedAthletesList.innerHTML = loadedFollowedAthletes
    .map(
      (a) => `
      <label class="followed-athlete-item">
        <input type="checkbox" name="followedAthlete" value="${escapeHtml(a.athleteId)}" data-name="${escapeHtml(a.name)}" checked />
        <span class="followed-athlete-name">${escapeHtml(a.name)}${a.isSelf ? ' (já)' : ''}</span>
      </label>
    `
    )
    .join('');
}

if (els.loadFollowedBtn) {
  els.loadFollowedBtn.addEventListener('click', async () => {
    els.roomError.hidden = true;
    els.loadFollowedBtn.disabled = true;
    els.loadFollowedBtn.textContent = 'Načítám…';
    try {
      const apiKey = els.newRoomTeamApiKey?.value.trim() || '';
      const res = await apiFetch('/api/intervals/followed', {
        method: 'POST',
        body: JSON.stringify({ apiKey }),
      });
      loadedFollowedAthletes = Array.isArray(res.athletes) ? res.athletes : [];
      renderFollowedPicker();
      if (loadedFollowedAthletes.length === 0) {
        els.roomError.textContent = 'Pod tímto API klíčem nebyli nalezeni žádní sledovaní sportovci.';
        els.roomError.hidden = false;
      }
    } catch (err) {
      els.roomError.textContent = err.message;
      els.roomError.hidden = false;
    } finally {
      els.loadFollowedBtn.disabled = false;
      els.loadFollowedBtn.textContent = 'Načíst sledované';
    }
  });
}

if (els.selectAllFollowedBtn) {
  els.selectAllFollowedBtn.addEventListener('click', () => {
    els.followedAthletesList
      ?.querySelectorAll('input[type="checkbox"]')
      .forEach((cb) => {
        cb.checked = true;
      });
  });
}

if (els.clearAllFollowedBtn) {
  els.clearAllFollowedBtn.addEventListener('click', () => {
    els.followedAthletesList
      ?.querySelectorAll('input[type="checkbox"]')
      .forEach((cb) => {
        cb.checked = false;
      });
  });
}

els.createRoomForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.roomError.hidden = true;

  const selectedAthletes = [];
  els.followedAthletesList
    ?.querySelectorAll('input[name="followedAthlete"]:checked')
    .forEach((cb) => {
      selectedAthletes.push({
        athleteId: cb.value,
        name: cb.dataset.name || cb.value,
      });
    });

  const totalSelected = selectedAthletes.length;
  const firstBatch = selectedAthletes.slice(0, PLAYER_BATCH_SIZE);
  const remainingBatches = chunkArray(selectedAthletes.slice(PLAYER_BATCH_SIZE), PLAYER_BATCH_SIZE);

  if (els.createRoomBtn) {
    els.createRoomBtn.disabled = true;
    els.createRoomBtn.textContent =
      totalSelected > 0
        ? `Vytvářím a stahuji ${Math.min(firstBatch.length, totalSelected)} / ${totalSelected} hráčů…`
        : 'Vytvářím…';
  }

  try {
    const res = await apiFetch('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        name: els.newRoomName.value.trim(),
        code: els.newRoomCode.value.trim(),
        teamApiKey: els.newRoomTeamApiKey?.value.trim() || '',
        selectedAthletes: firstBatch,
      }),
    });
    rememberKnownRoom(res.room.code);
    if (res.roomAdminToken) {
      saveRoomAdminToken(res.room.code, res.roomAdminToken);
    }

    let importedCount = res.importedCount || 0;
    let failedBatches = 0;
    let processed = firstBatch.length;

    for (const batch of remainingBatches) {
      if (els.createRoomBtn) {
        els.createRoomBtn.textContent = `Stahuji hráče ${processed} / ${totalSelected}…`;
      }
      try {
        const batchRes = await apiFetch(
          `/api/rooms/${encodeURIComponent(res.room.code)}/admin/players`,
          {
            method: 'POST',
            retryOnNetworkError: true,
            headers: res.roomAdminToken ? { 'x-room-admin-token': res.roomAdminToken } : {},
            body: JSON.stringify({ selectedAthletes: batch }),
          }
        );
        importedCount += batchRes.importedCount || 0;
      } catch {
        failedBatches += 1;
      }
      processed += batch.length;
    }

    els.newRoomName.value = '';
    els.newRoomCode.value = '';
    if (els.newRoomTeamApiKey) els.newRoomTeamApiKey.value = '';
    loadedFollowedAthletes = [];
    renderFollowedPicker();
    els.roomModalBackdrop.hidden = true;
    await enterRoom(res.room.code);
    const importInfo =
      importedCount > 0 ? ` Načteno ${importedCount}/${totalSelected} sledovaných hráčů.` : '';
    const warnInfo =
      failedBatches > 0 ? ' Zbytek můžeš kdykoli přidat přes Správce → Přidat hráče.' : '';
    showToast(`Místnost ${res.room.code} vytvořena! Máš status Správce (👑).${importInfo}${warnInfo}`);
  } catch (err) {
    els.roomError.textContent = err.message;
    els.roomError.hidden = false;
  } finally {
    if (els.createRoomBtn) {
      els.createRoomBtn.disabled = false;
      els.createRoomBtn.textContent = 'Vytvořit místnost';
    }
  }
});

// Device Identity Modal Listeners
if (els.deviceIdentityBtn) {
  els.deviceIdentityBtn.addEventListener('click', openIdentityModal);
}
if (els.closeIdentityModalBtn) {
  els.closeIdentityModalBtn.addEventListener('click', () => {
    dismissIdentityPrompt(state.roomCode);
    closeIdentityModal();
  });
}
if (els.skipIdentityBtn) {
  els.skipIdentityBtn.addEventListener('click', () => {
    dismissIdentityPrompt(state.roomCode);
    closeIdentityModal();
  });
}
if (els.identityModalBackdrop) {
  els.identityModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.identityModalBackdrop) {
      dismissIdentityPrompt(state.roomCode);
      closeIdentityModal();
    }
  });
}
if (els.openAdminFromIdentityBtn) {
  els.openAdminFromIdentityBtn.addEventListener('click', () => {
    dismissIdentityPrompt(state.roomCode);
    closeIdentityModal();
    openAdminModal();
  });
}

// Room Admin Modal Listeners
if (els.adminManageBtn) {
  els.adminManageBtn.addEventListener('click', openAdminModal);
}
if (els.closeAdminModalBtn) {
  els.closeAdminModalBtn.addEventListener('click', closeAdminModal);
}
if (els.cancelAdminUnlockBtn) {
  els.cancelAdminUnlockBtn.addEventListener('click', closeAdminModal);
}
if (els.adminModalBackdrop) {
  els.adminModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.adminModalBackdrop) closeAdminModal();
  });
}

if (els.adminUnlockForm) {
  els.adminUnlockForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (els.adminUnlockError) els.adminUnlockError.hidden = true;
    const apiKey = els.adminUnlockApiKey?.value.trim() || '';
    if (els.submitAdminUnlockBtn) {
      els.submitAdminUnlockBtn.disabled = true;
      els.submitAdminUnlockBtn.textContent = 'Ověřuji…';
    }
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/admin/verify`, {
        method: 'POST',
        body: JSON.stringify({ apiKey }),
      });
      if (res.roomAdminToken) {
        saveRoomAdminToken(state.roomCode, res.roomAdminToken);
      }
      renderHeaderAndTotals();
      renderHiddenPlayers();
      openAdminModal();
      showToast('Status Správce (👑) odemčen pro toto zařízení.');
    } catch (err) {
      if (els.adminUnlockError) {
        els.adminUnlockError.textContent = err.message;
        els.adminUnlockError.hidden = false;
      }
    } finally {
      if (els.submitAdminUnlockBtn) {
        els.submitAdminUnlockBtn.disabled = false;
        els.submitAdminUnlockBtn.textContent = 'Ověřit a odemknout správce';
      }
    }
  });
}

if (els.adminLoadFollowedBtn) {
  els.adminLoadFollowedBtn.addEventListener('click', async () => {
    if (els.adminPanelError) els.adminPanelError.hidden = true;
    const adminToken = getRoomAdminToken(state.roomCode);
    els.adminLoadFollowedBtn.disabled = true;
    els.adminLoadFollowedBtn.textContent = 'Načítám…';
    try {
      const data = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/admin/followed`, {
        method: 'POST',
        headers: adminToken ? { 'x-room-admin-token': adminToken } : {},
        body: JSON.stringify({}),
      });
      adminLoadedFollowed = data.athletes || [];
      renderAdminFollowedList();
      if (adminLoadedFollowed.length === 0) {
        showToast('Na tomto API účtu nebyli nalezeni žádní sledovaní sportovci.');
      }
    } catch (err) {
      if (els.adminPanelError) {
        els.adminPanelError.textContent = err.message;
        els.adminPanelError.hidden = false;
      }
    } finally {
      els.adminLoadFollowedBtn.disabled = false;
      els.adminLoadFollowedBtn.textContent = 'Načíst sledované';
    }
  });
}

if (els.adminAddSelectedBtn) {
  els.adminAddSelectedBtn.addEventListener('click', async () => {
    if (els.adminPanelError) els.adminPanelError.hidden = true;
    const selectedAthletes = [];
    els.adminFollowedList
      ?.querySelectorAll('input[name="adminFollowedAthlete"]:checked:not(:disabled)')
      .forEach((cb) => {
        selectedAthletes.push({
          athleteId: cb.value,
          name: cb.dataset.name || cb.value,
        });
      });

    if (selectedAthletes.length === 0) {
      showToast('Zaškrtni alespoň jednoho nového nebo skrytého hráče.');
      return;
    }

    const adminToken = getRoomAdminToken(state.roomCode);
    const batches = chunkArray(selectedAthletes, PLAYER_BATCH_SIZE);
    els.adminAddSelectedBtn.disabled = true;
    els.adminAddSelectedBtn.textContent = `Přidávám 0 / ${selectedAthletes.length}…`;
    try {
      let importedCount = 0;
      let failedBatches = 0;
      let processed = 0;

      for (const batch of batches) {
        els.adminAddSelectedBtn.textContent = `Přidávám ${processed} / ${selectedAthletes.length}…`;
        try {
          const res = await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/admin/players`, {
            method: 'POST',
            retryOnNetworkError: true,
            headers: adminToken ? { 'x-room-admin-token': adminToken } : {},
            body: JSON.stringify({ selectedAthletes: batch }),
          });
          importedCount += res.importedCount || 0;
        } catch {
          failedBatches += 1;
        }
        processed += batch.length;
      }

      if (importedCount === 0 && failedBatches === batches.length) {
        throw new Error('Nepodařilo se přidat vybrané hráče – zkus to prosím znovu.');
      }

      await loadRaceSnapshot({ keepFrame: true });
      renderAdminPlayersList();
      if (els.adminFollowedWrap) els.adminFollowedWrap.hidden = true;
      const warn = failedBatches > 0 ? ' (část dávek selhala, zbytek zkus přidat znovu)' : '';
      showToast(`Přidáno ${importedCount} z ${selectedAthletes.length} hráčů do místnosti.${warn}`);
    } catch (err) {
      if (els.adminPanelError) {
        els.adminPanelError.textContent = err.message;
        els.adminPanelError.hidden = false;
      }
    } finally {
      els.adminAddSelectedBtn.disabled = false;
      els.adminAddSelectedBtn.textContent = '+ Přidat vybrané';
    }
  });
}

if (els.adminDeleteRoomBtn) {
  els.adminDeleteRoomBtn.addEventListener('click', async () => {
    const snap = state.snapshot;
    if (!snap || snap.room.isDemo) return;
    if (
      !window.confirm(
        `Opravdu trvale smazat místnost „${snap.room.name}“ (${snap.room.code}) včetně všech uložených dat na této stránce?\n\n(V Intervals.icu se nic nezmění.)`
      )
    ) {
      return;
    }
    const adminToken = getRoomAdminToken(snap.room.code);
    els.adminDeleteRoomBtn.disabled = true;
    try {
      await apiFetch(`/api/rooms/${encodeURIComponent(snap.room.code)}`, {
        method: 'DELETE',
        headers: adminToken ? { 'x-room-admin-token': adminToken } : {},
      });
      removeRoomAdminToken(snap.room.code);
      forgetKnownRoom(snap.room.code);
      closeAdminModal();
      showToast(`Místnost „${snap.room.name}“ byla smazána.`);
      state.roomCode = 'DEMO-POLO';
      await loadRaceSnapshot();
    } catch (err) {
      if (els.adminPanelError) {
        els.adminPanelError.textContent = err.message;
        els.adminPanelError.hidden = false;
      }
      els.adminDeleteRoomBtn.disabled = false;
    }
  });
}

/* ==================== SHARE RESULT CARD (PNG) ==================== */
let currentShareCard = null;
let currentShareCardMode = 'standings';

function closeShareCardModal() {
  if (els.shareCardModalBackdrop) els.shareCardModalBackdrop.hidden = true;
}

async function renderShareCardPreview() {
  if (!state.snapshot || !els.shareCardPreviewImg) return;
  try {
    currentShareCard = await generateShareCard(state.snapshot, { mode: currentShareCardMode });
    els.shareCardPreviewImg.src = currentShareCard.dataUrl;

    if (els.shareCardNativeShareBtn) {
      const canShareFiles =
        typeof navigator.canShare === 'function' &&
        typeof File === 'function' &&
        navigator.canShare({
          files: [new File([currentShareCard.blob], currentShareCard.filename, { type: 'image/png' })],
        });
      els.shareCardNativeShareBtn.hidden = !canShareFiles;
    }
  } catch (err) {
    showToast(err.message || 'Nepodařilo se vygenerovat kartu.');
  }
}

async function openShareCardModal() {
  if (!state.snapshot) {
    showToast('Nejprve načti data místnosti.');
    return;
  }
  closeHeaderMenu();
  if (els.shareCardModalBackdrop) els.shareCardModalBackdrop.hidden = false;
  await renderShareCardPreview();
}

if (els.openShareCardBtn) {
  els.openShareCardBtn.addEventListener('click', openShareCardModal);
}
if (els.openShareCardMenuBtn) {
  els.openShareCardMenuBtn.addEventListener('click', openShareCardModal);
}
if (els.closeShareCardModalBtn) {
  els.closeShareCardModalBtn.addEventListener('click', closeShareCardModal);
}
if (els.shareCardModalBackdrop) {
  els.shareCardModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.shareCardModalBackdrop) closeShareCardModal();
  });
}

if (els.shareCardModeBtns) {
  els.shareCardModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      currentShareCardMode = btn.dataset.cardMode || 'standings';
      els.shareCardModeBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
      renderShareCardPreview();
    });
  });
}

if (els.shareCardDownloadBtn) {
  els.shareCardDownloadBtn.addEventListener('click', () => {
    if (!currentShareCard) return;
    const a = document.createElement('a');
    a.href = currentShareCard.dataUrl;
    a.download = currentShareCard.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('Karta výsledků byla stažena jako PNG.');
  });
}

if (els.shareCardCopyBtn) {
  els.shareCardCopyBtn.addEventListener('click', async () => {
    if (!currentShareCard) return;
    try {
      if (navigator.clipboard && typeof window.ClipboardItem === 'function') {
        await navigator.clipboard.write([
          new window.ClipboardItem({ 'image/png': currentShareCard.blob }),
        ]);
        showToast('Obrázek zkopírován do schránky – stačí vložit (Ctrl+V) do chatu!');
      } else {
        showToast('Tvůj prohlížeč nepodporuje kopírování obrázků – použij Stáhnout PNG.');
      }
    } catch {
      showToast('Kopírování selhalo – použij Stáhnout PNG.');
    }
  });
}

if (els.shareCardNativeShareBtn) {
  els.shareCardNativeShareBtn.addEventListener('click', async () => {
    if (!currentShareCard || typeof navigator.share !== 'function') return;
    try {
      const file = new File([currentShareCard.blob], currentShareCard.filename, { type: 'image/png' });
      await navigator.share({
        title: `Intervals Arena – ${state.snapshot?.room?.name || 'Výsledky'}`,
        files: [file],
      });
    } catch {
      // user cancelled share sheet
    }
  });
}

/* ==================== PWA INSTALL & SERVICE WORKER ==================== */
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (els.installPwaBtn) {
    els.installPwaBtn.hidden = false;
  }
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (els.installPwaBtn) {
    els.installPwaBtn.hidden = true;
  }
  showToast('Intervals Arena byla přidána na plochu!');
});

if (els.installPwaBtn) {
  els.installPwaBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (outcome === 'accepted') {
      els.installPwaBtn.hidden = true;
    }
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration is optional
    });
  });
}

els.closeDrawerBtn.addEventListener('click', closePlayerDrawer);
els.playerDrawerBackdrop.addEventListener('click', (e) => {
  if (e.target === els.playerDrawerBackdrop) closePlayerDrawer();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (gpsMapView.isFullscreen) {
      gpsMapView.setFullscreen(false);
      return;
    }
    closeHeaderMenu();
    closeJoinModal();
    closePlayerDrawer();
    closeIdentityModal();
    closeAdminModal();
    closeInviteModal();
    closeShareCardModal();
    els.roomModalBackdrop.hidden = true;
  }
});

if (els.brandHomeBtn) {
  els.brandHomeBtn.addEventListener('click', () => {
    if (state.viewMode === 'welcome') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    showWelcomeScreen();
  });
}

if (els.welcomeDemoBtn) {
  els.welcomeDemoBtn.addEventListener('click', () => {
    enterRoom('DEMO-POLO', { tab: 'race' });
  });
}

if (els.welcomeCreateRoomBtn) {
  els.welcomeCreateRoomBtn.addEventListener('click', () => {
    openRoomModal({ focusCreate: true });
  });
}

if (els.welcomeDemoLinks) {
  els.welcomeDemoLinks.forEach((btn) => {
    btn.addEventListener('click', () => {
      enterRoom('DEMO-POLO', { tab: btn.dataset.demoTab || 'race' });
    });
  });
}

if (els.welcomeEnterCodeForm) {
  els.welcomeEnterCodeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = (els.welcomeRoomCodeInput?.value || '').trim().toUpperCase();
    if (!code) return;
    if (els.welcomeCodeError) els.welcomeCodeError.hidden = true;
    if (els.welcomeEnterCodeBtn) {
      els.welcomeEnterCodeBtn.disabled = true;
      els.welcomeEnterCodeBtn.textContent = 'Hledám…';
    }
    try {
      await apiFetch(`/api/rooms/${encodeURIComponent(code)}/race`);
      if (els.welcomeRoomCodeInput) els.welcomeRoomCodeInput.value = '';
      await enterRoom(code);
    } catch (err) {
      if (els.welcomeCodeError) {
        els.welcomeCodeError.textContent = err.message;
        els.welcomeCodeError.hidden = false;
      }
    } finally {
      if (els.welcomeEnterCodeBtn) {
        els.welcomeEnterCodeBtn.disabled = false;
        els.welcomeEnterCodeBtn.textContent = 'Vstoupit';
      }
    }
  });
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  applyTheme(current === 'dark' ? 'light' : 'dark', { persist: true });
}

if (els.themeToggleBtn) {
  els.themeToggleBtn.addEventListener('click', toggleTheme);
}

if (els.themeMenuBtn) {
  els.themeMenuBtn.addEventListener('click', toggleTheme);
}

if (themeMediaQuery && typeof themeMediaQuery.addEventListener === 'function') {
  themeMediaQuery.addEventListener('change', (e) => {
    if (!getSavedTheme()) {
      applyTheme(e.matches ? 'dark' : 'light');
    }
  });
}

function initSlidingIndicators() {
  const containers = [
    ...document.querySelectorAll('.segmented'),
    document.getElementById('mainNav'),
  ].filter(Boolean);

  for (const container of containers) {
    if (container.querySelector(':scope > .sliding-pill')) continue;
    const itemSelector = container.id === 'mainNav' ? '.main-nav-tab' : '.seg-btn';

    const pill = document.createElement('span');
    pill.className = 'sliding-pill is-instant';
    pill.setAttribute('aria-hidden', 'true');
    container.prepend(pill);
    container.classList.add('has-sliding-pill');

    let wasVisible = false;

    const update = (forceInstant = false) => {
      const active = container.querySelector(`:scope > ${itemSelector}.is-active`);
      const visible =
        Boolean(active) &&
        container.offsetWidth > 0 &&
        container.offsetHeight > 0 &&
        active.offsetWidth > 0 &&
        active.offsetHeight > 0;

      if (!visible) {
        wasVisible = false;
        pill.style.opacity = '0';
        return;
      }

      const instant = forceInstant || !wasVisible;
      if (instant) {
        pill.classList.add('is-instant');
      }

      pill.style.width = `${active.offsetWidth}px`;
      pill.style.height = `${active.offsetHeight}px`;
      pill.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
      pill.style.opacity = '1';

      if (instant) {
        // Flush layout so the next active change animates smoothly
        void pill.offsetWidth;
        pill.classList.remove('is-instant');
      }
      wasVisible = true;
    };

    const mo = new MutationObserver(() => update(false));
    mo.observe(container, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => update(true));
      ro.observe(container);
    }

    requestAnimationFrame(() => update(true));
    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      document.fonts.ready.then(() => update(true));
    }
  }
}

// Boot
applyTheme(getInitialTheme());
initSlidingIndicators();
initColorPicker();
if (state.viewMode === 'welcome') {
  showWelcomeScreen();
} else {
  enterRoom(state.roomCode);
}

