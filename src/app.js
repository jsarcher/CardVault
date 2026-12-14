import {
  deleteCard,
  getAllCards,
  importCards,
  saveCard
} from './db.js';
import {
  captureFrameFromVideo,
  processImageFile,
  rotateDataUrl90,
  setTorchEnabled,
  startCameraStream,
  stopCameraStream,
  supportsLiveCamera
} from './camera.js';
import {
  backupToGoogleDrive,
  getLastCloudSync,
  getSavedGoogleClientId,
  loadGoogleIdentityScript,
  requestGoogleAccessToken,
  restoreFromGoogleDrive,
  saveBackupViaShareOrDownload,
  saveGoogleClientId
} from './cloud.js';

const LS_AUTO_DRIVE = 'cardvault_auto_drive_backup';

const state = {
  cards: [],
  searchQuery: '',
  activeHashtags: new Set(),
  highlightedCardId: null,
  selectedCardId: null,
  detailSide: 'front',
  deferredInstallPrompt: null,

  // Capture / Edit draft state
  draft: null,
  stream: null,
  videoTrack: null,
  torchOn: false
};

const els = {
  cardCountSubtitle: document.getElementById('cardCountSubtitle'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  hashtagFilterBar: document.getElementById('hashtagFilterBar'),
  azJumpBar: document.getElementById('azJumpBar'),
  cardsContainer: document.getElementById('cardsContainer'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyDesc: document.getElementById('emptyDesc'),
  emptyAddBtn: document.getElementById('emptyAddBtn'),
  emptyRestoreBtn: document.getElementById('emptyRestoreBtn'),
  addCardFab: document.getElementById('addCardFab'),

  // Capture modal
  captureModal: document.getElementById('captureModal'),
  captureCloseBtn: document.getElementById('captureCloseBtn'),
  captureStepBadge: document.getElementById('captureStepBadge'),
  captureTitle: document.getElementById('captureTitle'),
  captureSkipBackBtn: document.getElementById('captureSkipBackBtn'),
  cameraStage: document.getElementById('cameraStage'),
  cameraPrompt: document.getElementById('cameraPrompt'),
  viewfinderWrap: document.getElementById('viewfinderWrap'),
  cameraVideo: document.getElementById('cameraVideo'),
  cardGuideFrame: document.getElementById('cardGuideFrame'),
  guideLabel: document.getElementById('guideLabel'),
  cameraFallbackBox: document.getElementById('cameraFallbackBox'),
  cameraFallbackMsg: document.getElementById('cameraFallbackMsg'),
  fallbackNativeCamBtn: document.getElementById('fallbackNativeCamBtn'),
  previewWrap: document.getElementById('previewWrap'),
  capturedPreviewImg: document.getElementById('capturedPreviewImg'),
  rotatePreviewBtn: document.getElementById('rotatePreviewBtn'),
  retakeBtn: document.getElementById('retakeBtn'),
  confirmSideBtn: document.getElementById('confirmSideBtn'),
  cameraControls: document.getElementById('cameraControls'),
  nativeCameraBtn: document.getElementById('nativeCameraBtn'),
  shutterBtn: document.getElementById('shutterBtn'),
  torchBtn: document.getElementById('torchBtn'),
  galleryBtn: document.getElementById('galleryBtn'),
  nativeCameraInput: document.getElementById('nativeCameraInput'),
  galleryInput: document.getElementById('galleryInput'),

  // Details form
  detailsStage: document.getElementById('detailsStage'),
  editFrontThumbBtn: document.getElementById('editFrontThumbBtn'),
  editBackThumbBtn: document.getElementById('editBackThumbBtn'),
  summaryFrontImg: document.getElementById('summaryFrontImg'),
  summaryBackImg: document.getElementById('summaryBackImg'),
  summaryBackPlaceholder: document.getElementById('summaryBackPlaceholder'),
  cardNameInput: document.getElementById('cardNameInput'),
  cardNameError: document.getElementById('cardNameError'),
  cardNotesInput: document.getElementById('cardNotesInput'),
  saveCardBtn: document.getElementById('saveCardBtn'),

  // Detail modal
  detailModal: document.getElementById('detailModal'),
  detailBackBtn: document.getElementById('detailBackBtn'),
  detailCardName: document.getElementById('detailCardName'),
  detailEditBtn: document.getElementById('detailEditBtn'),
  tabFrontBtn: document.getElementById('tabFrontBtn'),
  tabBackBtn: document.getElementById('tabBackBtn'),
  detailCardViewport: document.getElementById('detailCardViewport'),
  detailCardImg: document.getElementById('detailCardImg'),
  detailNoBackState: document.getElementById('detailNoBackState'),
  detailAddBackBtn: document.getElementById('detailAddBackBtn'),
  fullscreenScanBtn: document.getElementById('fullscreenScanBtn'),
  detailNotesText: document.getElementById('detailNotesText'),
  detailDeleteBtn: document.getElementById('detailDeleteBtn'),

  // Fullscreen viewer
  fullscreenViewer: document.getElementById('fullscreenViewer'),
  closeFullscreenBtn: document.getElementById('closeFullscreenBtn'),
  fullscreenImg: document.getElementById('fullscreenImg'),
  fsFrontBtn: document.getElementById('fsFrontBtn'),
  fsBackBtn: document.getElementById('fsBackBtn'),

  // Settings / Install / Backup
  installPromptBtn: document.getElementById('installPromptBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  settingsModal: document.getElementById('settingsModal'),
  settingsCloseBtn: document.getElementById('settingsCloseBtn'),
  driveStatusBadge: document.getElementById('driveStatusBadge'),
  lastCloudSyncText: document.getElementById('lastCloudSyncText'),
  driveBackupBtn: document.getElementById('driveBackupBtn'),
  driveRestoreBtn: document.getElementById('driveRestoreBtn'),
  autoDriveBackupToggle: document.getElementById('autoDriveBackupToggle'),
  googleSetupDetails: document.getElementById('googleSetupDetails'),
  currentOriginCode: document.getElementById('currentOriginCode'),
  googleClientIdInput: document.getElementById('googleClientIdInput'),
  saveClientIdBtn: document.getElementById('saveClientIdBtn'),
  settingsInstallBtn: document.getElementById('settingsInstallBtn'),
  exportBackupBtn: document.getElementById('exportBackupBtn'),
  importBackupBtn: document.getElementById('importBackupBtn'),
  importBackupInput: document.getElementById('importBackupInput'),

  // iOS Add to Home Screen guide
  iosInstallModal: document.getElementById('iosInstallModal'),
  iosInstallCloseBtn: document.getElementById('iosInstallCloseBtn'),
  iosInstallGotItBtn: document.getElementById('iosInstallGotItBtn'),

  toast: document.getElementById('toast')
};

let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2600);
}

function getLetterGroup(name) {
  const first = (name || '').trim().charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : '#';
}

const HASHTAG_RE = /(?:^|[\s,;(])(#[A-Za-z0-9_-]+)/g;

function extractHashtags(notes) {
  if (!notes) return [];
  const tags = [];
  let match;
  HASHTAG_RE.lastIndex = 0;
  while ((match = HASHTAG_RE.exec(notes)) !== null) {
    tags.push(match[1]);
  }
  return tags;
}

function getAllHashtags(cards) {
  const tagMap = new Map();
  for (const card of cards) {
    for (const tag of extractHashtags(card.notes)) {
      const key = tag.toLowerCase();
      if (!tagMap.has(key)) {
        tagMap.set(key, tag);
      }
    }
  }

  for (const activeKey of Array.from(state.activeHashtags)) {
    if (!tagMap.has(activeKey)) {
      state.activeHashtags.delete(activeKey);
    }
  }

  return Array.from(tagMap.entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

function renderHashtagBar(allTags) {
  if (!els.hashtagFilterBar) return;
  els.hashtagFilterBar.innerHTML = '';
  if (allTags.length === 0) {
    els.hashtagFilterBar.classList.add('hidden');
    return;
  }

  els.hashtagFilterBar.classList.remove('hidden');

  if (state.activeHashtags.size > 0) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'tag-pill tag-pill-clear';
    clearBtn.textContent = 'All';
    clearBtn.addEventListener('click', () => {
      state.activeHashtags.clear();
      renderLibrary();
    });
    els.hashtagFilterBar.appendChild(clearBtn);
  }

  for (const tag of allTags) {
    const isActive = state.activeHashtags.has(tag.key);
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `tag-pill${isActive ? ' active' : ''}`;
    pill.textContent = tag.label;
    pill.setAttribute('aria-pressed', String(isActive));
    pill.addEventListener('click', () => {
      if (state.activeHashtags.has(tag.key)) {
        state.activeHashtags.delete(tag.key);
      } else {
        state.activeHashtags.add(tag.key);
      }
      renderLibrary();
    });
    els.hashtagFilterBar.appendChild(pill);
  }
}

function getFilteredCards() {
  const q = state.searchQuery.trim().toLowerCase();
  const hasTagFilter = state.activeHashtags.size > 0;
  if (!q && !hasTagFilter) return state.cards;

  return state.cards.filter((card) => {
    if (q) {
      const matchesText =
        (card.name || '').toLowerCase().includes(q) ||
        (card.notes || '').toLowerCase().includes(q);
      if (!matchesText) return false;
    }

    if (hasTagFilter) {
      const cardTagKeys = new Set(extractHashtags(card.notes).map((t) => t.toLowerCase()));
      for (const activeKey of state.activeHashtags) {
        if (!cardTagKeys.has(activeKey)) return false;
      }
    }

    return true;
  });
}

function renderLibrary() {
  const total = state.cards.length;
  els.cardCountSubtitle.textContent = `${total} ${total === 1 ? 'card' : 'cards'} · A–Z`;

  const allTags = getAllHashtags(state.cards);
  renderHashtagBar(allTags);

  const filtered = getFilteredCards();
  els.cardsContainer.innerHTML = '';
  els.azJumpBar.innerHTML = '';

  if (filtered.length === 0) {
    els.azJumpBar.classList.add('hidden');
    els.emptyState.classList.remove('hidden');
    if (state.searchQuery.trim() || state.activeHashtags.size > 0) {
      els.emptyTitle.textContent = 'No matching cards';
      els.emptyDesc.textContent = state.searchQuery.trim()
        ? `No cards or notes matched "${state.searchQuery.trim()}".`
        : 'No cards matched all selected hashtags.';
      els.emptyAddBtn.classList.add('hidden');
      els.emptyRestoreBtn.classList.add('hidden');
    } else {
      els.emptyTitle.textContent = 'No membership cards yet';
      els.emptyDesc.innerHTML =
        'Tap the <strong>+</strong> button below to take a photo of the front and back of your first card.';
      els.emptyAddBtn.classList.remove('hidden');
      els.emptyRestoreBtn.classList.remove('hidden');
    }
    return;
  }

  els.emptyState.classList.add('hidden');

  const groups = new Map();
  for (const card of filtered) {
    const letter = getLetterGroup(card.name);
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(card);
  }

  const letters = Array.from(groups.keys());
  if (letters.length > 1) {
    els.azJumpBar.classList.remove('hidden');
    for (const letter of letters) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'az-pill';
      pill.textContent = letter;
      pill.addEventListener('click', () => {
        const target = document.getElementById(`az-group-${letter}`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      els.azJumpBar.appendChild(pill);
    }
  } else {
    els.azJumpBar.classList.add('hidden');
  }

  for (const [letter, groupCards] of groups.entries()) {
    const section = document.createElement('section');
    section.className = 'az-section';
    section.id = `az-group-${letter}`;

    const header = document.createElement('h2');
    header.className = 'az-section-header';
    header.textContent = letter;
    section.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'cards-grid';

    for (const card of groupCards) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'card-tile';
      tile.dataset.cardId = card.id;
      if (state.highlightedCardId === card.id) {
        tile.classList.add('highlight-new');
      }

      const thumbFrame = document.createElement('div');
      thumbFrame.className = 'card-thumb-frame';

      const img = document.createElement('img');
      img.src = card.frontThumb || card.frontImage;
      img.alt = `${card.name} card front`;
      img.loading = 'lazy';
      thumbFrame.appendChild(img);

      const badges = document.createElement('div');
      badges.className = 'card-badges';
      if (card.backImage) {
        const backBadge = document.createElement('span');
        backBadge.className = 'mini-badge';
        backBadge.textContent = 'Front + Back';
        badges.appendChild(backBadge);
      }
      if (card.notes) {
        const noteBadge = document.createElement('span');
        noteBadge.className = 'mini-badge';
        noteBadge.textContent = 'Note';
        badges.appendChild(noteBadge);
      }
      if (badges.childElementCount > 0) {
        thumbFrame.appendChild(badges);
      }

      const meta = document.createElement('div');
      meta.className = 'card-tile-meta';

      const nameEl = document.createElement('p');
      nameEl.className = 'card-tile-name';
      nameEl.textContent = card.name;
      meta.appendChild(nameEl);

      if (card.notes) {
        const notePreview = document.createElement('p');
        notePreview.className = 'card-tile-note';
        notePreview.textContent = card.notes;
        meta.appendChild(notePreview);
      }

      tile.appendChild(thumbFrame);
      tile.appendChild(meta);
      tile.addEventListener('click', () => openDetailModal(card.id));
      grid.appendChild(tile);
    }

    section.appendChild(grid);
    els.cardsContainer.appendChild(section);
  }
}

async function refreshLibrary(highlightId = null) {
  state.cards = await getAllCards();
  state.highlightedCardId = highlightId;
  renderLibrary();

  if (highlightId) {
    const targetTile = els.cardsContainer.querySelector(`[data-card-id="${CSS.escape(highlightId)}"]`);
    if (targetTile) {
      targetTile.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => {
      state.highlightedCardId = null;
      const el = els.cardsContainer.querySelector('.card-tile.highlight-new');
      if (el) el.classList.remove('highlight-new');
    }, 2400);
  }
}

/* ============================================================================
 * Guided Add / Edit Card Flow
 * ========================================================================== */

function releaseCamera() {
  if (state.stream) {
    stopCameraStream(state.stream);
    state.stream = null;
    state.videoTrack = null;
  }
  state.torchOn = false;
  els.torchBtn.classList.remove('active');
  els.torchBtn.classList.add('hidden');
  els.cameraVideo.srcObject = null;
}

async function activateLiveCamera() {
  releaseCamera();
  els.cameraFallbackBox.classList.add('hidden');

  if (!supportsLiveCamera()) {
    els.cameraFallbackMsg.textContent =
      'Live preview needs HTTPS or localhost. Tap below to use your phone camera directly.';
    els.cameraFallbackBox.classList.remove('hidden');
    els.shutterBtn.disabled = true;
    return;
  }

  try {
    const { stream, track, hasTorch } = await startCameraStream(els.cameraVideo, 'environment');
    state.stream = stream;
    state.videoTrack = track;
    els.shutterBtn.disabled = false;
    if (hasTorch) {
      els.torchBtn.classList.remove('hidden');
    }
  } catch {
    els.cameraFallbackMsg.textContent =
      'Camera preview was blocked or unavailable. You can still use your phone camera or photo library.';
    els.cameraFallbackBox.classList.remove('hidden');
    els.shutterBtn.disabled = true;
  }
}

function startNewCardFlow() {
  state.draft = {
    id: null,
    createdAt: null,
    name: '',
    notes: '',
    frontImage: '',
    frontThumb: '',
    backImage: '',
    backThumb: '',
    step: 'front', // 'front' | 'back' | 'details'
    pendingPair: null,
    returnToDetailsAfterCapture: false
  };
  openCaptureModal();
}

function startEditCardFlow(card, initialStep = 'details') {
  state.draft = {
    id: card.id,
    createdAt: card.createdAt,
    name: card.name,
    notes: card.notes || '',
    frontImage: card.frontImage,
    frontThumb: card.frontThumb,
    backImage: card.backImage || '',
    backThumb: card.backThumb || '',
    step: initialStep,
    pendingPair: null,
    returnToDetailsAfterCapture: initialStep !== 'details'
  };
  closeDetailModal();
  openCaptureModal();
}

function openCaptureModal() {
  els.captureModal.classList.remove('hidden');
  renderCaptureStep();
}

function closeCaptureModal() {
  releaseCamera();
  state.draft = null;
  els.captureModal.classList.add('hidden');
}

function renderCaptureStep() {
  const draft = state.draft;
  if (!draft) return;

  if (draft.step === 'front' || draft.step === 'back') {
    const isFront = draft.step === 'front';
    els.cameraStage.classList.remove('hidden');
    els.detailsStage.classList.add('hidden');

    els.captureStepBadge.textContent = isFront ? 'Step 1 of 3' : 'Step 2 of 3';
    els.captureTitle.textContent = isFront ? 'Front of Card' : 'Back of Card';
    els.captureSkipBackBtn.classList.toggle('hidden', isFront);
    els.cameraPrompt.innerHTML = isFront
      ? 'Take a photo of the <strong>FRONT</strong> of your membership card.'
      : 'Now take a photo of the <strong>BACK</strong> of your membership card.';
    els.guideLabel.textContent = isFront ? 'ALIGN FRONT OF CARD' : 'ALIGN BACK OF CARD';
    els.confirmSideBtn.textContent = isFront
      ? draft.returnToDetailsAfterCapture
        ? 'Use Front Photo →'
        : 'Next: Back of Card →'
      : 'Next: Name & Notes →';

    if (draft.pendingPair) {
      releaseCamera();
      els.viewfinderWrap.classList.add('hidden');
      els.cameraControls.classList.add('hidden');
      els.previewWrap.classList.remove('hidden');
      els.capturedPreviewImg.src = draft.pendingPair.fullImage;
    } else {
      els.previewWrap.classList.add('hidden');
      els.viewfinderWrap.classList.remove('hidden');
      els.cameraControls.classList.remove('hidden');
      activateLiveCamera();
    }
    return;
  }

  // Step 3: Name & Notes
  releaseCamera();
  els.cameraStage.classList.add('hidden');
  els.detailsStage.classList.remove('hidden');
  els.captureSkipBackBtn.classList.add('hidden');
  els.captureStepBadge.textContent = draft.id ? 'Edit Card' : 'Step 3 of 3';
  els.captureTitle.textContent = draft.id ? 'Edit Card Details' : 'Card Name & Notes';

  els.summaryFrontImg.src = draft.frontThumb || draft.frontImage;
  if (draft.backImage) {
    els.summaryBackImg.src = draft.backThumb || draft.backImage;
    els.summaryBackImg.classList.remove('hidden');
    els.summaryBackPlaceholder.classList.add('hidden');
  } else {
    els.summaryBackImg.classList.add('hidden');
    els.summaryBackPlaceholder.classList.remove('hidden');
  }

  els.cardNameInput.value = draft.name;
  els.cardNotesInput.value = draft.notes;
  els.cardNameError.classList.add('hidden');
  els.saveCardBtn.textContent = draft.id ? 'Save Changes' : 'Save to Library';

  setTimeout(() => {
    els.cardNameInput.focus();
  }, 80);
}

function handleCapturedPair(pair) {
  if (!state.draft) return;
  state.draft.pendingPair = pair;
  renderCaptureStep();
}

async function handleFileSelection(file) {
  if (!file) return;
  try {
    const pair = await processImageFile(file);
    handleCapturedPair(pair);
  } catch (err) {
    showToast(err.message || 'Could not load image.');
  }
}

function confirmCurrentSide() {
  const draft = state.draft;
  if (!draft || !draft.pendingPair) return;

  if (draft.step === 'front') {
    draft.frontImage = draft.pendingPair.fullImage;
    draft.frontThumb = draft.pendingPair.thumbImage;
    draft.pendingPair = null;
    if (draft.returnToDetailsAfterCapture) {
      draft.returnToDetailsAfterCapture = false;
      draft.step = 'details';
    } else {
      draft.step = 'back';
    }
  } else if (draft.step === 'back') {
    draft.backImage = draft.pendingPair.fullImage;
    draft.backThumb = draft.pendingPair.thumbImage;
    draft.pendingPair = null;
    draft.returnToDetailsAfterCapture = false;
    draft.step = 'details';
  }
  renderCaptureStep();
}

/* ============================================================================
 * Card Detail & Fullscreen Scan Viewer
 * ========================================================================== */

function getSelectedCard() {
  return state.cards.find((c) => c.id === state.selectedCardId) || null;
}

function renderDetailModal() {
  const card = getSelectedCard();
  if (!card) {
    closeDetailModal();
    return;
  }

  els.detailCardName.textContent = card.name;
  const isFront = state.detailSide === 'front';
  els.tabFrontBtn.classList.toggle('active', isFront);
  els.tabFrontBtn.setAttribute('aria-selected', String(isFront));
  els.tabBackBtn.classList.toggle('active', !isFront);
  els.tabBackBtn.setAttribute('aria-selected', String(!isFront));

  const imgSrc = isFront ? card.frontImage : card.backImage;
  if (imgSrc) {
    els.detailCardImg.src = imgSrc;
    els.detailCardImg.classList.remove('hidden');
    els.detailNoBackState.classList.add('hidden');
    els.fullscreenScanBtn.disabled = false;
  } else {
    els.detailCardImg.classList.add('hidden');
    els.detailNoBackState.classList.remove('hidden');
    els.fullscreenScanBtn.disabled = true;
  }

  if (card.notes) {
    els.detailNotesText.textContent = card.notes;
    els.detailNotesText.classList.remove('empty');
  } else {
    els.detailNotesText.textContent = 'No notes added.';
    els.detailNotesText.classList.add('empty');
  }
}

function openDetailModal(cardId) {
  state.selectedCardId = cardId;
  state.detailSide = 'front';
  renderDetailModal();
  els.detailModal.classList.remove('hidden');
}

function closeDetailModal() {
  els.detailModal.classList.add('hidden');
  state.selectedCardId = null;
}

function openFullscreenViewer() {
  const card = getSelectedCard();
  if (!card) return;
  const imgSrc = state.detailSide === 'front' ? card.frontImage : card.backImage;
  if (!imgSrc) return;

  els.fullscreenImg.src = imgSrc;
  els.fsFrontBtn.classList.toggle('active', state.detailSide === 'front');
  els.fsBackBtn.classList.toggle('active', state.detailSide === 'back');
  els.fsBackBtn.classList.toggle('hidden', !card.backImage);
  els.fullscreenViewer.classList.remove('hidden');
}

function closeFullscreenViewer() {
  els.fullscreenViewer.classList.add('hidden');
}

/* ============================================================================
 * Backup Export / Import & PWA Install
 * ========================================================================== */

async function exportBackup() {
  const cards = await getAllCards();
  try {
    const mode = await saveBackupViaShareOrDownload(cards);
    if (mode === 'downloaded') {
      showToast(`Exported ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`);
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    showToast('Could not export backup.');
  }
}

function renderCloudSettings() {
  const clientId = getSavedGoogleClientId();
  const lastSync = getLastCloudSync();
  const autoEnabled = localStorage.getItem(LS_AUTO_DRIVE) === '1';

  els.currentOriginCode.textContent = window.location.origin;
  els.googleClientIdInput.value = clientId;
  els.autoDriveBackupToggle.checked = autoEnabled;

  if (clientId) {
    els.driveStatusBadge.textContent = 'Configured';
    els.driveStatusBadge.classList.add('ready');
    els.googleSetupDetails.open = false;
  } else {
    els.driveStatusBadge.textContent = 'Setup needed';
    els.driveStatusBadge.classList.remove('ready');
    els.googleSetupDetails.open = true;
  }

  if (lastSync) {
    const date = new Date(lastSync);
    els.lastCloudSyncText.textContent = Number.isNaN(date.getTime())
      ? `Last cloud backup: ${lastSync}`
      : `Last cloud backup: ${date.toLocaleString()}`;
  } else {
    els.lastCloudSyncText.textContent = 'No Google Drive backup recorded yet.';
  }
}

function openSettingsModal() {
  renderCloudSettings();
  els.settingsModal.classList.remove('hidden');
}

async function handleDriveBackup(silent = false) {
  const clientId = getSavedGoogleClientId();
  if (!clientId) {
    if (!silent) {
      els.googleSetupDetails.open = true;
      els.googleClientIdInput.focus();
      showToast('Paste your Google OAuth Client ID first.');
    }
    return;
  }

  if (!silent) {
    els.driveBackupBtn.disabled = true;
    els.driveBackupBtn.textContent = 'Backing up to Google Drive...';
  }

  // Request the OAuth token up front (within the user gesture) so iOS doesn't
  // block the Google sign-in popup.
  await requestGoogleAccessToken(clientId);

  try {
    const cards = await getAllCards();
    const res = await backupToGoogleDrive(cards, clientId, (done, total) => {
      if (!silent) {
        els.driveBackupBtn.textContent = `Uploading image ${done} of ${total}...`;
      }
    });
    renderCloudSettings();
    if (!silent) {
      showToast(
        `Backed up ${res.count} ${res.count === 1 ? 'card' : 'cards'} (${res.imageCount} ${res.imageCount === 1 ? 'image' : 'images'}) to Cardvault`
      );
    }
  } catch (err) {
    if (!silent) {
      showToast(err.message || 'Google Drive backup failed.');
    }
  } finally {
    if (!silent) {
      els.driveBackupBtn.disabled = false;
      els.driveBackupBtn.textContent = '☁ Back Up to Google Drive';
    }
  }
}

async function handleDriveRestore() {
  const clientId = getSavedGoogleClientId();
  if (!clientId) {
    els.googleSetupDetails.open = true;
    els.googleClientIdInput.focus();
    showToast('Paste your Google OAuth Client ID first.');
    return;
  }

  els.driveRestoreBtn.disabled = true;
  els.driveRestoreBtn.textContent = 'Restoring from Google Drive...';

  await requestGoogleAccessToken(clientId);

  try {
    const { cards } = await restoreFromGoogleDrive(clientId);
    const count = await importCards(cards);
    await refreshLibrary();
    els.settingsModal.classList.add('hidden');
    showToast(`Restored ${count} ${count === 1 ? 'card' : 'cards'} from Google Drive`);
  } catch (err) {
    showToast(err.message || 'Google Drive restore failed.');
  } finally {
    els.driveRestoreBtn.disabled = false;
    els.driveRestoreBtn.textContent = '↻ One-Click Restore from Google Drive';
  }
}

async function maybeAutoBackupToDrive() {
  if (localStorage.getItem(LS_AUTO_DRIVE) !== '1') return;
  if (!getSavedGoogleClientId() || !navigator.onLine) return;
  await handleDriveBackup(true);
}

async function handleImportFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : parsed.cards;
    const count = await importCards(list);
    await refreshLibrary();
    els.settingsModal.classList.add('hidden');
    showToast(`Imported ${count} ${count === 1 ? 'card' : 'cards'}`);
  } catch {
    showToast('Could not import backup file.');
  }
}

function isIosDevice() {
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isRunningStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

async function triggerInstallPrompt() {
  if (state.deferredInstallPrompt) {
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    els.installPromptBtn?.classList.add('hidden');
    els.settingsInstallBtn?.classList.add('hidden');
    return;
  }

  if (isIosDevice() && !isRunningStandalone()) {
    els.settingsModal?.classList.add('hidden');
    els.iosInstallModal?.classList.remove('hidden');
  }
}

/* ============================================================================
 * Event Listeners
 * ========================================================================== */

function bindEvents() {
  els.searchInput?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    els.clearSearchBtn?.classList.toggle('hidden', !state.searchQuery);
    renderLibrary();
  });

  els.clearSearchBtn?.addEventListener('click', () => {
    state.searchQuery = '';
    if (els.searchInput) els.searchInput.value = '';
    els.clearSearchBtn?.classList.add('hidden');
    renderLibrary();
  });

  els.addCardFab?.addEventListener('click', startNewCardFlow);
  els.emptyAddBtn?.addEventListener('click', startNewCardFlow);
  els.emptyRestoreBtn?.addEventListener('click', openSettingsModal);
  els.captureCloseBtn?.addEventListener('click', closeCaptureModal);

  els.captureSkipBackBtn?.addEventListener('click', () => {
    if (!state.draft) return;
    state.draft.pendingPair = null;
    state.draft.step = 'details';
    renderCaptureStep();
  });

  els.shutterBtn?.addEventListener('click', () => {
    try {
      const pair = captureFrameFromVideo(els.cameraVideo, els.cardGuideFrame);
      handleCapturedPair(pair);
    } catch (err) {
      showToast(err.message || 'Capture failed. Try Phone Cam.');
    }
  });

  els.torchBtn?.addEventListener('click', async () => {
    state.torchOn = !state.torchOn;
    const ok = await setTorchEnabled(state.videoTrack, state.torchOn);
    if (!ok) state.torchOn = false;
    els.torchBtn?.classList.toggle('active', state.torchOn);
  });

  els.nativeCameraBtn?.addEventListener('click', () => els.nativeCameraInput?.click());
  els.fallbackNativeCamBtn?.addEventListener('click', () => els.nativeCameraInput?.click());
  els.galleryBtn?.addEventListener('click', () => els.galleryInput?.click());

  els.nativeCameraInput?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    handleFileSelection(file);
  });

  els.galleryInput?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    handleFileSelection(file);
  });

  els.rotatePreviewBtn?.addEventListener('click', async () => {
    if (!state.draft || !state.draft.pendingPair) return;
    const rotated = await rotateDataUrl90(state.draft.pendingPair.fullImage);
    state.draft.pendingPair = rotated;
    renderCaptureStep();
  });

  els.retakeBtn?.addEventListener('click', () => {
    if (!state.draft) return;
    state.draft.pendingPair = null;
    renderCaptureStep();
  });

  els.confirmSideBtn?.addEventListener('click', confirmCurrentSide);

  els.editFrontThumbBtn?.addEventListener('click', () => {
    if (!state.draft) return;
    state.draft.name = els.cardNameInput?.value || '';
    state.draft.notes = els.cardNotesInput?.value || '';
    state.draft.pendingPair = null;
    state.draft.returnToDetailsAfterCapture = true;
    state.draft.step = 'front';
    renderCaptureStep();
  });

  els.editBackThumbBtn?.addEventListener('click', () => {
    if (!state.draft) return;
    state.draft.name = els.cardNameInput?.value || '';
    state.draft.notes = els.cardNotesInput?.value || '';
    state.draft.pendingPair = null;
    state.draft.returnToDetailsAfterCapture = true;
    state.draft.step = 'back';
    renderCaptureStep();
  });

  els.cardNameInput?.addEventListener('input', () => {
    if (els.cardNameInput.value.trim()) {
      els.cardNameError?.classList.add('hidden');
    }
  });

  els.detailsStage?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.draft) return;

    const name = els.cardNameInput.value.trim();
    if (!name) {
      els.cardNameError.classList.remove('hidden');
      els.cardNameInput.focus();
      return;
    }

    const saved = await saveCard({
      id: state.draft.id,
      createdAt: state.draft.createdAt,
      name,
      notes: els.cardNotesInput.value,
      frontImage: state.draft.frontImage,
      frontThumb: state.draft.frontThumb,
      backImage: state.draft.backImage,
      backThumb: state.draft.backThumb
    });

    const wasEdit = Boolean(state.draft.id);
    closeCaptureModal();
    await refreshLibrary(saved.id);
    showToast(wasEdit ? `Updated "${saved.name}"` : `Saved "${saved.name}"`);
    maybeAutoBackupToDrive();
  });

  // Detail modal events
  els.detailBackBtn?.addEventListener('click', closeDetailModal);

  els.detailEditBtn?.addEventListener('click', () => {
    const card = getSelectedCard();
    if (card) startEditCardFlow(card, 'details');
  });

  els.detailAddBackBtn?.addEventListener('click', () => {
    const card = getSelectedCard();
    if (card) startEditCardFlow(card, 'back');
  });

  els.tabFrontBtn?.addEventListener('click', () => {
    state.detailSide = 'front';
    renderDetailModal();
  });

  els.tabBackBtn?.addEventListener('click', () => {
    state.detailSide = 'back';
    renderDetailModal();
  });

  els.detailCardViewport?.addEventListener('click', () => {
    const card = getSelectedCard();
    if (!card || !card.backImage) return;
    state.detailSide = state.detailSide === 'front' ? 'back' : 'front';
    renderDetailModal();
  });

  els.fullscreenScanBtn?.addEventListener('click', openFullscreenViewer);
  els.closeFullscreenBtn?.addEventListener('click', closeFullscreenViewer);

  els.fsFrontBtn?.addEventListener('click', () => {
    state.detailSide = 'front';
    renderDetailModal();
    openFullscreenViewer();
  });

  els.fsBackBtn?.addEventListener('click', () => {
    state.detailSide = 'back';
    renderDetailModal();
    openFullscreenViewer();
  });

  els.detailDeleteBtn?.addEventListener('click', async () => {
    const card = getSelectedCard();
    if (!card) return;
    if (!window.confirm(`Delete "${card.name}" from your library?`)) return;

    await deleteCard(card.id);
    closeDetailModal();
    await refreshLibrary();
    showToast(`Deleted "${card.name}"`);
    maybeAutoBackupToDrive();
  });

  // Settings / Install / Backup
  els.settingsBtn?.addEventListener('click', openSettingsModal);

  els.settingsCloseBtn?.addEventListener('click', () => {
    els.settingsModal?.classList.add('hidden');
  });

  els.saveClientIdBtn?.addEventListener('click', () => {
    saveGoogleClientId(els.googleClientIdInput?.value || '');
    renderCloudSettings();
    showToast(
      getSavedGoogleClientId()
        ? 'Google Client ID saved'
        : 'Google Client ID cleared'
    );
  });

  els.autoDriveBackupToggle?.addEventListener('change', (e) => {
    localStorage.setItem(LS_AUTO_DRIVE, e.target.checked ? '1' : '0');
  });

  els.driveBackupBtn?.addEventListener('click', () => handleDriveBackup(false));
  els.driveRestoreBtn?.addEventListener('click', handleDriveRestore);

  els.installPromptBtn?.addEventListener('click', triggerInstallPrompt);
  els.settingsInstallBtn?.addEventListener('click', triggerInstallPrompt);
  els.iosInstallCloseBtn?.addEventListener('click', () => {
    els.iosInstallModal?.classList.add('hidden');
  });
  els.iosInstallGotItBtn?.addEventListener('click', () => {
    els.iosInstallModal?.classList.add('hidden');
  });
  els.exportBackupBtn?.addEventListener('click', exportBackup);
  els.importBackupBtn?.addEventListener('click', () => els.importBackupInput?.click());
  els.importBackupInput?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    handleImportFile(file);
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    els.installPromptBtn?.classList.remove('hidden');
    els.settingsInstallBtn?.classList.remove('hidden');
  });
}

async function init() {
  bindEvents();
  // Preload Google Identity Services so the Drive backup popup opens within
  // the user-gesture window on iOS (avoids "pop-up failed"/blocked popups).
  loadGoogleIdentityScript().catch(() => {});

  if (isIosDevice() && !isRunningStandalone()) {
    els.installPromptBtn?.classList.remove('hidden');
    if (els.settingsInstallBtn) {
      els.settingsInstallBtn.textContent = 'Add to iPhone Home Screen';
      els.settingsInstallBtn.classList.remove('hidden');
    }
  }

  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    navigator.storage.persist().catch(() => {
      // Best-effort request to prevent automatic browser eviction
    });
  }

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      showToast('Updating to latest version...');
      setTimeout(() => window.location.reload(), 700);
    });

    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch(() => {
        // Service worker registration is optional in non-HTTPS dev contexts
      });
  }

  await refreshLibrary();
}

init();
