/**
 * Intervals Wrapped — Main Application Controller.
 * Connects Setup view (API / CSV / Demo), Analytics engine, Story player, and PNG export.
 */

import { fetchIntervalsData, fetchTeamIntervalsData } from './api/intervals.js';
import { parseIntervalsCsv } from './parsers/csv.js';
import { generateDemoDataset, generateTeamDemoDataset } from './data/demo.js';
import { computeWrapped, computeTeamWrapped, getPeriodBounds } from './analytics/wrapped.js';
import { getSlides } from './ui/slides.js';
import { downloadWrappedPoster } from './ui/poster.js';
import { logWrappedView } from './api/tracker.js';

const AUTO_ADVANCE_MS = 7500;

const state = {
  period: 'last365',
  activeTab: 'api',
  apiMode: 'personal',
  csvParsed: null,
  wrapped: null,
  slides: [],
  currentIndex: 0,
  isPaused: false,
  posterTheme: 'carbon',
  timerId: null,
  touchStartX: null,
};

// DOM elements
const els = {
  setupView: document.getElementById('setup-view'),
  storyView: document.getElementById('story-view'),
  periodSelector: document.getElementById('period-selector'),
  tabButtons: Array.from(document.querySelectorAll('.tab-btn')),
  tabPanels: Array.from(document.querySelectorAll('.tab-panel')),
  apiModeSwitch: document.getElementById('api-mode-switch'),
  fieldTeamName: document.getElementById('field-team-name'),
  inputTeamName: document.getElementById('input-team-name'),
  formApi: document.getElementById('form-api'),
  inputAthleteId: document.getElementById('input-athlete-id'),
  inputApiKey: document.getElementById('input-api-key'),
  btnToggleKey: document.getElementById('btn-toggle-key'),
  btnLoadApi: document.getElementById('btn-load-api'),
  inputCsvName: document.getElementById('input-csv-name'),
  dropzone: document.getElementById('dropzone'),
  inputCsvFile: document.getElementById('input-csv-file'),
  csvFileStatus: document.getElementById('csv-file-status'),
  btnLoadCsv: document.getElementById('btn-load-csv'),
  btnLaunchDemo: document.getElementById('btn-launch-demo'),
  btnLaunchTeamDemo: document.getElementById('btn-launch-team-demo'),
  btnHeaderDemo: document.getElementById('btn-header-demo'),
  setupError: document.getElementById('setup-error'),

  // Story player
  storyStage: document.getElementById('story-stage'),
  storyProgress: document.getElementById('story-progress'),
  storyCounter: document.getElementById('story-counter'),
  slideContainer: document.getElementById('slide-container'),
  btnAutoplay: document.getElementById('btn-autoplay'),
  btnOverview: document.getElementById('btn-overview'),
  btnExit: document.getElementById('btn-exit'),
  btnPrevDesktop: document.getElementById('btn-prev-desktop'),
  btnNextDesktop: document.getElementById('btn-next-desktop'),
  tapLeft: document.getElementById('tap-left'),
  tapRight: document.getElementById('tap-right'),
  overviewDrawer: document.getElementById('overview-drawer'),
  overviewList: document.getElementById('overview-list'),
  btnCloseOverview: document.getElementById('btn-close-overview'),
  storyToast: document.getElementById('story-toast'),
};

function showError(msg) {
  if (!msg) {
    els.setupError.hidden = true;
    els.setupError.textContent = '';
    return;
  }
  els.setupError.textContent = msg;
  els.setupError.hidden = false;
}

function showToast(msg) {
  els.storyToast.textContent = msg;
  els.storyToast.hidden = false;
  clearTimeout(showToast._tid);
  showToast._tid = setTimeout(() => {
    els.storyToast.hidden = true;
  }, 2600);
}

/* ==========================================================================
   Setup View Interactions
   ========================================================================== */

els.periodSelector.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill');
  if (!btn) return;
  state.period = btn.dataset.period;
  els.periodSelector.querySelectorAll('.pill').forEach((p) => {
    p.classList.toggle('is-active', p === btn);
  });
  showError('');
});

els.tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    state.activeTab = target;
    els.tabButtons.forEach((b) => {
      const active = b.dataset.tab === target;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    els.tabPanels.forEach((panel) => {
      panel.classList.toggle('is-active', panel.dataset.panel === target);
    });
    showError('');
  });
});

if (els.apiModeSwitch) {
  els.apiModeSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
    state.apiMode = btn.dataset.mode;
    els.apiModeSwitch.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });
    const isTeamMode = state.apiMode === 'team';
    els.fieldTeamName.hidden = !isTeamMode;
    els.btnLoadApi.textContent = isTeamMode
      ? 'Načíst data týmu a spustit Wrapped'
      : 'Načíst data a spustit Wrapped';
    showError('');
  });
}

els.btnToggleKey.addEventListener('click', () => {
  const isPass = els.inputApiKey.type === 'password';
  els.inputApiKey.type = isPass ? 'text' : 'password';
  els.btnToggleKey.textContent = isPass ? 'Skrýt' : 'Zobrazit';
});

// API Form Submit (Personal or Team)
els.formApi.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');

  const apiKey = els.inputApiKey.value.trim();
  const athleteId = els.inputAthleteId.value.trim() || '0';
  const bounds = getPeriodBounds(state.period);
  const isTeamMode = state.apiMode === 'team';

  els.btnLoadApi.disabled = true;
  els.btnLoadApi.textContent = isTeamMode
    ? 'Načítám seznam sledovaných…'
    : 'Načítám data z Intervals.icu…';

  try {
    if (isTeamMode) {
      const teamName = els.inputTeamName.value.trim();
      const res = await fetchTeamIntervalsData({
        athleteId,
        apiKey,
        oldest: bounds.oldest,
        newest: bounds.newest,
        teamName,
        onProgress: ({ stage, loaded, total }) => {
          if (stage === 'activities' && total > 0) {
            els.btnLoadApi.textContent = `Načítám data týmu (${loaded} / ${total})…`;
          }
        },
      });

      const wrapped = computeTeamWrapped(res.members, {
        period: state.period,
        teamName: res.teamName,
        totalRosterCount: res.totalRosterCount,
      });

      startStory(wrapped, 'api-team');
      if (res.skippedMembers.length > 0) {
        showToast(
          `Načteno ${res.members.length} z ${res.totalRosterCount} sledovaných (ostatní bez dat v API).`
        );
      }
    } else {
      const res = await fetchIntervalsData({
        athleteId,
        apiKey,
        oldest: bounds.oldest,
        newest: bounds.newest,
      });

      const wrapped = computeWrapped(res.activities, res.wellness, {
        period: state.period,
        athleteName: res.athleteName,
      });

      startStory(wrapped, 'api');
      if (res.omittedStravaCount > 0) {
        showToast(
          `Pozn.: ${res.omittedStravaCount} aktivit ze Stravy nebylo v API (zkus CSV export).`
        );
      }
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  } finally {
    els.btnLoadApi.disabled = false;
    els.btnLoadApi.textContent = isTeamMode
      ? 'Načíst data týmu a spustit Wrapped'
      : 'Načíst data a spustit Wrapped';
  }
});

// CSV Upload & Drag-n-Drop
async function handleCsvFile(file) {
  showError('');
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseIntervalsCsv(text);
    state.csvParsed = parsed;
    els.csvFileStatus.textContent = `✓ ${file.name} (${parsed.activities.length} aktivit připraveno)`;
    els.btnLoadCsv.disabled = false;
  } catch (err) {
    state.csvParsed = null;
    els.csvFileStatus.textContent = '';
    els.btnLoadCsv.disabled = true;
    showError(err instanceof Error ? err.message : String(err));
  }
}

els.dropzone.addEventListener('click', () => els.inputCsvFile.click());
els.dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    els.inputCsvFile.click();
  }
});

els.inputCsvFile.addEventListener('change', () => {
  handleCsvFile(els.inputCsvFile.files?.[0]);
});

els.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.dropzone.classList.add('is-dragover');
});

els.dropzone.addEventListener('dragleave', () => {
  els.dropzone.classList.remove('is-dragover');
});

els.dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  els.dropzone.classList.remove('is-dragover');
  const file = e.dataTransfer?.files?.[0];
  handleCsvFile(file);
});

els.btnLoadCsv.addEventListener('click', () => {
  showError('');
  if (!state.csvParsed) return;
  try {
    const athleteName = els.inputCsvName.value.trim() || 'Sportovec';
    const wrapped = computeWrapped(state.csvParsed.activities, state.csvParsed.wellness, {
      period: state.period,
      athleteName,
    });
    startStory(wrapped, 'csv');
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
});

// Demo Launches (Personal & Team)
function launchDemo() {
  showError('');
  const demo = generateDemoDataset();
  const wrapped = computeWrapped(demo.activities, demo.wellness, {
    period: 'last365',
    athleteName: demo.athleteName,
  });
  startStory(wrapped, 'demo');
}

function launchTeamDemo() {
  showError('');
  const demo = generateTeamDemoDataset();
  const wrapped = computeTeamWrapped(demo.members, {
    period: 'last365',
    teamName: demo.teamName,
    totalRosterCount: demo.totalRosterCount,
  });
  startStory(wrapped, 'demo');
}

els.btnLaunchDemo.addEventListener('click', launchDemo);
if (els.btnLaunchTeamDemo) {
  els.btnLaunchTeamDemo.addEventListener('click', launchTeamDemo);
}
els.btnHeaderDemo.addEventListener('click', launchDemo);

/* ==========================================================================
   Story Player Engine
   ========================================================================== */

function clearAutoTimer() {
  if (state.timerId) {
    clearTimeout(state.timerId);
    state.timerId = null;
  }
}

function scheduleAutoAdvance() {
  clearAutoTimer();
  // Don't auto-advance away from final summary slide or when paused
  if (state.isPaused || state.currentIndex >= state.slides.length - 1) return;
  state.timerId = setTimeout(() => {
    goToSlide(state.currentIndex + 1);
  }, AUTO_ADVANCE_MS);
}

function renderProgress() {
  els.storyProgress.innerHTML = state.slides
    .map((s, idx) => {
      const cls =
        idx < state.currentIndex
          ? 'is-done'
          : idx === state.currentIndex
            ? 'is-active'
            : '';
      return `
        <button type="button" class="progress-seg ${cls}" data-slide-idx="${idx}" aria-label="Přejít na kartu ${idx + 1}: ${s.title}">
          <div class="progress-seg__fill" style="--story-dur: ${AUTO_ADVANCE_MS}ms"></div>
        </button>
      `;
    })
    .join('');

  els.storyProgress.querySelectorAll('.progress-seg').forEach((seg) => {
    seg.addEventListener('click', () => {
      goToSlide(Number(seg.dataset.slideIdx));
    });
  });
}

function bindSummaryActions() {
  const downloadBtn = document.getElementById('btn-download-png');
  const replayBtn = document.getElementById('btn-replay-story');
  const changeBtn = document.getElementById('btn-change-source');
  const themeBtns = document.querySelectorAll('[data-poster-theme]');

  if (downloadBtn) {
    downloadBtn.addEventListener('click', () => {
      downloadWrappedPoster(state.wrapped, state.posterTheme);
      showToast('Souhrnná karta byla stažena jako PNG.');
    });
  }

  if (replayBtn) {
    replayBtn.addEventListener('click', () => {
      state.isPaused = false;
      updatePauseUi();
      goToSlide(0);
    });
  }

  if (changeBtn) {
    changeBtn.addEventListener('click', exitStory);
  }

  themeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.posterTheme = btn.dataset.posterTheme;
      state.slides = getSlides(state.wrapped, { posterTheme: state.posterTheme });
      renderCurrentSlide(false);
    });
  });
}

function renderCurrentSlide(resetTimer = true) {
  const slide = state.slides[state.currentIndex];
  if (!slide) return;

  // Apply color world theme class
  els.storyStage.className = `story-stage ${slide.themeClass}${state.isPaused ? ' is-paused' : ''}`;
  els.storyCounter.textContent = `${state.currentIndex + 1} / ${state.slides.length}`;
  els.btnPrevDesktop.disabled = state.currentIndex === 0;
  els.btnNextDesktop.disabled = state.currentIndex === state.slides.length - 1;

  // On summary slide, disable tap zones so interactive poster buttons are always unobstructed
  const isSummary = slide.id === 'summary';
  els.tapLeft.style.pointerEvents = isSummary ? 'none' : 'auto';
  els.tapRight.style.pointerEvents = isSummary ? 'none' : 'auto';

  els.slideContainer.innerHTML = slide.render();
  if (isSummary) {
    bindSummaryActions();
  }

  if (resetTimer) {
    renderProgress();
    scheduleAutoAdvance();
  }
}

function goToSlide(index) {
  if (!state.slides.length) return;
  const clamped = Math.max(0, Math.min(state.slides.length - 1, index));
  state.currentIndex = clamped;
  els.overviewDrawer.hidden = true;
  renderCurrentSlide(true);
}

function updatePauseUi() {
  els.storyStage.classList.toggle('is-paused', state.isPaused);
  els.btnAutoplay.textContent = state.isPaused ? 'Spustit' : 'Pozastavit';
}

function togglePause() {
  state.isPaused = !state.isPaused;
  updatePauseUi();
  if (state.isPaused) {
    clearAutoTimer();
  } else {
    renderProgress();
    scheduleAutoAdvance();
  }
}

function openOverview() {
  state.isPaused = true;
  updatePauseUi();
  clearAutoTimer();

  els.overviewList.innerHTML = state.slides
    .map(
      (s, idx) => `
      <button type="button" class="overview-item ${idx === state.currentIndex ? 'is-current' : ''}" data-jump="${idx}">
        <span>${idx + 1}. ${s.title}</span>
        <span class="mono-num">→</span>
      </button>
    `
    )
    .join('');

  els.overviewList.querySelectorAll('.overview-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      goToSlide(Number(btn.dataset.jump));
    });
  });

  els.overviewDrawer.hidden = false;
}

function startStory(wrapped, source = 'demo') {
  logWrappedView(wrapped, source);
  state.wrapped = wrapped;
  state.posterTheme = 'carbon';
  state.slides = getSlides(wrapped, { posterTheme: state.posterTheme });
  state.currentIndex = 0;
  state.isPaused = false;
  updatePauseUi();

  els.setupView.hidden = true;
  els.storyView.hidden = false;
  renderCurrentSlide(true);
}

function exitStory() {
  clearAutoTimer();
  els.overviewDrawer.hidden = true;
  els.storyView.hidden = true;
  els.setupView.hidden = false;
}

// Story Player Events
els.tapLeft.addEventListener('click', () => goToSlide(state.currentIndex - 1));
els.tapRight.addEventListener('click', () => goToSlide(state.currentIndex + 1));
els.btnPrevDesktop.addEventListener('click', () => goToSlide(state.currentIndex - 1));
els.btnNextDesktop.addEventListener('click', () => goToSlide(state.currentIndex + 1));
els.btnAutoplay.addEventListener('click', togglePause);
els.btnOverview.addEventListener('click', openOverview);
els.btnCloseOverview.addEventListener('click', () => {
  els.overviewDrawer.hidden = true;
});
els.btnExit.addEventListener('click', exitStory);

// Keyboard navigation
window.addEventListener('keydown', (e) => {
  if (els.storyView.hidden) return;
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    goToSlide(state.currentIndex + 1);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    goToSlide(state.currentIndex - 1);
  } else if (e.key === ' ') {
    e.preventDefault();
    togglePause();
  } else if (e.key === 'Escape') {
    if (!els.overviewDrawer.hidden) {
      els.overviewDrawer.hidden = true;
    } else {
      exitStory();
    }
  }
});

// Touch swipe support
els.storyStage.addEventListener(
  'touchstart',
  (e) => {
    state.touchStartX = e.changedTouches[0]?.clientX ?? null;
  },
  { passive: true }
);

els.storyStage.addEventListener(
  'touchend',
  (e) => {
    if (state.touchStartX === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - state.touchStartX;
    state.touchStartX = null;
    if (Math.abs(dx) > 48) {
      if (dx < 0) goToSlide(state.currentIndex + 1);
      else goToSlide(state.currentIndex - 1);
    }
  },
  { passive: true }
);
