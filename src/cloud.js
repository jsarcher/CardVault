const GIS_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ROOT_FOLDER_NAME = 'Cardvault';
const BACKUP_FILENAME = 'cardvault-backup.json';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

const GOOGLE_CLIENT_ID =
  '319196806729-f50lji91flu39eb2lrfrdnfp4pvlq7ol.apps.googleusercontent.com';

const LS_CLIENT_ID = 'cardvault_google_client_id';
const LS_LAST_SYNC = 'cardvault_last_cloud_sync';

let gisLoadPromise = null;
let cachedToken = null;
let cachedTokenExpiry = 0;

export function getSavedGoogleClientId() {
  return GOOGLE_CLIENT_ID || localStorage.getItem(LS_CLIENT_ID) || '';
}

export function saveGoogleClientId(clientId) {
  const cleaned = (clientId || '').trim();
  if (cleaned) {
    localStorage.setItem(LS_CLIENT_ID, cleaned);
  } else {
    localStorage.removeItem(LS_CLIENT_ID);
  }
  cachedToken = null;
  cachedTokenExpiry = 0;
}

export function getLastCloudSync() {
  return localStorage.getItem(LS_LAST_SYNC) || '';
}

function setLastCloudSync(isoString) {
  localStorage.setItem(LS_LAST_SYNC, isoString);
}

export function loadGoogleIdentityScript() {
  if (window.google && window.google.accounts && window.google.accounts.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not load Google Sign-In. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestGoogleAccessToken(clientId) {
  const id = (clientId || getSavedGoogleClientId()).trim();
  if (!id) {
    throw new Error('Google OAuth Client ID is not configured.');
  }

  if (cachedToken && Date.now() < cachedTokenExpiry - 30_000) {
    return cachedToken;
  }

  if (!(window.google && window.google.accounts && window.google.accounts.oauth2)) {
    await loadGoogleIdentityScript();
  }

  return new Promise((resolve, reject) => {
    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: id,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error || 'Google sign-in failed.'));
          return;
        }
        cachedToken = response.access_token;
        const expiresInSec = Number(response.expires_in) || 3500;
        cachedTokenExpiry = Date.now() + expiresInSec * 1000;
        resolve(cachedToken);
      },
      error_callback: (err) => {
        reject(new Error((err && err.message) || 'Google sign-in popup was closed or blocked.'));
      }
    });

    tokenClient.requestAccessToken({ prompt: '' });
  });
}

function escapeDriveQuery(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getLetterFolderName(cardName) {
  const first = (cardName || '').trim().charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : '#';
}

function sanitizeCardTitle(name) {
  const cleaned = (name || 'Card')
    .trim()
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ');
  return cleaned || 'Card';
}

function dataUrlToBlob(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  const mime = match[1] || 'image/jpeg';
  const binaryStr = atob(match[2]);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function getExtensionForMime(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

async function driveJsonFetch(accessToken, url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Google Drive request failed (${res.status}). ${detail}`.trim());
  }
  return res.json();
}

async function findOrCreateFolder(accessToken, folderName, parentId = 'root') {
  const q =
    `name='${escapeDriveQuery(folderName)}' and ` +
    `mimeType='${FOLDER_MIME}' and ` +
    `'${escapeDriveQuery(parentId)}' in parents and trashed=false`;

  const params = new URLSearchParams({
    q,
    fields: 'files(id,name)',
    pageSize: '1'
  });

  const data = await driveJsonFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`
  );
  if (data.files && data.files[0]) {
    return data.files[0].id;
  }

  const created = await driveJsonFetch(
    accessToken,
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: FOLDER_MIME,
        parents: [parentId]
      })
    }
  );

  return created.id;
}

async function listExistingChildren(accessToken, parentId) {
  const results = [];
  let pageToken = '';

  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQuery(parentId)}' in parents and trashed=false`,
      fields: 'nextPageToken,files(id,name,mimeType,parents,description,appProperties,modifiedTime)',
      pageSize: '200'
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await driveJsonFetch(
      accessToken,
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`
    );
    if (Array.isArray(data.files)) {
      results.push(...data.files);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return results;
}

async function uploadMultipartDriveFile(accessToken, metadata, mediaBlob) {
  const boundary = `cardvault_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const metaPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mediaBlob.type || 'application/octet-stream'}\r\n\r\n`;
  const closePart = `\r\n--${boundary}--`;

  const body = new Blob([metaPart, mediaBlob, closePart], {
    type: `multipart/related; boundary=${boundary}`
  });

  return driveJsonFetch(
    accessToken,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
    {
      method: 'POST',
      body
    }
  );
}

async function updateDriveFileMediaAndMeta(accessToken, fileId, metadata, mediaBlob, addParentId, removeParentIds) {
  await driveJsonFetch(
    accessToken,
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': mediaBlob.type || 'application/octet-stream' },
      body: mediaBlob
    }
  );

  const params = new URLSearchParams({ fields: 'id,name' });
  if (addParentId) params.set('addParents', addParentId);
  if (removeParentIds && removeParentIds.length > 0) {
    params.set('removeParents', removeParentIds.join(','));
  }

  return driveJsonFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(metadata)
    }
  );
}

async function trashDriveFile(accessToken, fileId) {
  await driveJsonFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true })
    }
  );
}

async function findRootFolder(accessToken) {
  const params = new URLSearchParams({
    q: `name='${escapeDriveQuery(ROOT_FOLDER_NAME)}' and mimeType='${FOLDER_MIME}' and 'root' in parents and trashed=false`,
    fields: 'files(id,name)',
    pageSize: '1'
  });

  const data = await driveJsonFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`
  );
  return (data.files && data.files[0]) || null;
}

async function findBackupJsonInRoot(accessToken, rootFolderId) {
  const params = new URLSearchParams({
    q: `name='${BACKUP_FILENAME}' and '${escapeDriveQuery(rootFolderId)}' in parents and trashed=false`,
    fields: 'files(id,name,modifiedTime,size)',
    pageSize: '1'
  });

  const data = await driveJsonFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`
  );
  return (data.files && data.files[0]) || null;
}

export async function backupToGoogleDrive(cards, clientId, onProgress = null) {
  const accessToken = await requestGoogleAccessToken(clientId);
  const rootFolderId = await findOrCreateFolder(accessToken, ROOT_FOLDER_NAME, 'root');
  const rootChildren = await listExistingChildren(accessToken, rootFolderId);

  const letterFolderMap = new Map();
  let existingBackupFile = null;

  for (const item of rootChildren) {
    if (item.mimeType === FOLDER_MIME) {
      letterFolderMap.set(item.name, item.id);
    } else if (item.name === BACKUP_FILENAME) {
      existingBackupFile = item;
    }
  }

  // Index existing Drive image files by "<cardId>:<side>"
  const existingImageMap = new Map();
  for (const folderId of letterFolderMap.values()) {
    const children = await listExistingChildren(accessToken, folderId);
    for (const file of children) {
      if (file.mimeType === FOLDER_MIME) continue;
      const props = file.appProperties || {};
      if (props.cardvaultId && props.cardvaultSide) {
        existingImageMap.set(`${props.cardvaultId}:${props.cardvaultSide}`, file);
      }
    }
  }

  // Prepare image upload tasks (only creating letter folders when an image exists)
  const imageTasks = [];
  for (const card of cards) {
    const title = sanitizeCardTitle(card.name);
    const letter = getLetterFolderName(card.name);
    if (card.frontImage) {
      imageTasks.push({
        card,
        side: 'Front',
        sideKey: 'front',
        letter,
        title,
        dataUrl: card.frontImage
      });
    }
    if (card.backImage) {
      imageTasks.push({
        card,
        side: 'Back',
        sideKey: 'back',
        letter,
        title,
        dataUrl: card.backImage
      });
    }
  }

  const desiredKeys = new Set();
  for (let i = 0; i < imageTasks.length; i += 1) {
    const task = imageTasks[i];
    if (typeof onProgress === 'function') {
      onProgress(i + 1, imageTasks.length, task.card.name);
    }

    let letterFolderId = letterFolderMap.get(task.letter);
    if (!letterFolderId) {
      letterFolderId = await findOrCreateFolder(accessToken, task.letter, rootFolderId);
      letterFolderMap.set(task.letter, letterFolderId);
    }

    const blob = dataUrlToBlob(task.dataUrl);
    const ext = getExtensionForMime(blob.type);
    const fileName = `${task.title}-${task.side}.${ext}`;
    const key = `${task.card.id}:${task.sideKey}`;
    desiredKeys.add(key);

    const existingFile = existingImageMap.get(key);
    const appProperties = {
      cardvaultId: task.card.id,
      cardvaultSide: task.sideKey
    };

    if (existingFile) {
      const currentParents = Array.isArray(existingFile.parents) ? existingFile.parents : [];
      const needsMove = !currentParents.includes(letterFolderId);
      await updateDriveFileMediaAndMeta(
        accessToken,
        existingFile.id,
        {
          name: fileName,
          description: task.card.notes || '',
          appProperties
        },
        blob,
        needsMove ? letterFolderId : null,
        needsMove ? currentParents : null
      );
    } else {
      await uploadMultipartDriveFile(
        accessToken,
        {
          name: fileName,
          parents: [letterFolderId],
          description: task.card.notes || '',
          appProperties
        },
        blob
      );
    }
  }

  // Trash Drive images whose card/side was deleted
  for (const [key, file] of existingImageMap.entries()) {
    if (!desiredKeys.has(key)) {
      await trashDriveFile(accessToken, file.id);
    }
  }

  // Save/update JSON snapshot inside Cardvault/ for instant 1-click restore
  const exportedAt = new Date().toISOString();
  const payload = JSON.stringify({
    app: 'CardVault',
    version: 1,
    exportedAt,
    cards
  });
  const jsonBlob = new Blob([payload], { type: 'application/json' });

  if (existingBackupFile && existingBackupFile.id) {
    await updateDriveFileMediaAndMeta(
      accessToken,
      existingBackupFile.id,
      { name: BACKUP_FILENAME },
      jsonBlob,
      null,
      null
    );
  } else {
    await uploadMultipartDriveFile(
      accessToken,
      {
        name: BACKUP_FILENAME,
        parents: [rootFolderId],
        description: 'CardVault full backup snapshot for one-click restore'
      },
      jsonBlob
    );
  }

  setLastCloudSync(exportedAt);
  return { count: cards.length, imageCount: imageTasks.length, exportedAt };
}

export async function restoreFromGoogleDrive(clientId) {
  const accessToken = await requestGoogleAccessToken(clientId);
  const rootFolder = await findRootFolder(accessToken);

  if (!rootFolder || !rootFolder.id) {
    throw new Error('No "Cardvault" folder found in your Google Drive yet.');
  }

  const existing = await findBackupJsonInRoot(accessToken, rootFolder.id);
  if (!existing || !existing.id) {
    throw new Error('No CardVault backup snapshot found inside your "Cardvault" folder.');
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existing.id)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );

  if (!res.ok) {
    throw new Error(`Failed to download Google Drive backup (${res.status}).`);
  }

  const parsed = await res.json();
  const cards = Array.isArray(parsed) ? parsed : parsed.cards;
  if (!Array.isArray(cards)) {
    throw new Error('Google Drive backup file has an invalid format.');
  }

  return {
    cards,
    exportedAt: parsed.exportedAt || existing.modifiedTime || ''
  };
}

/**
 * Shares a backup JSON file via the native OS Share Sheet (lets iPhone users
 * tap "Save to Files -> iCloud Drive" and Android users save to Drive/Files),
 * falling back to a standard file download where file sharing is unavailable.
 */
export async function saveBackupViaShareOrDownload(cards) {
  const payload = JSON.stringify({
    app: 'CardVault',
    version: 1,
    exportedAt: new Date().toISOString(),
    cards
  });
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `cardvault-backup-${dateStamp}.json`;
  const file = new File([payload], filename, { type: 'application/json' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({
      title: 'CardVault Backup',
      text: 'Save to iCloud Drive, Google Drive, or Files',
      files: [file]
    });
    return 'shared';
  }

  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}
