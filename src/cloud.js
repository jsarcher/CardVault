const GIS_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const BACKUP_FILENAME = 'cardvault-backup.json';

const LS_CLIENT_ID = 'cardvault_google_client_id';
const LS_LAST_SYNC = 'cardvault_last_cloud_sync';

let gisLoadPromise = null;
let cachedToken = null;
let cachedTokenExpiry = 0;

export function getSavedGoogleClientId() {
  return localStorage.getItem(LS_CLIENT_ID) || '';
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

function loadGoogleIdentityScript() {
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
    throw new Error('Enter your Google OAuth Client ID first.');
  }

  if (cachedToken && Date.now() < cachedTokenExpiry - 30_000) {
    return cachedToken;
  }

  await loadGoogleIdentityScript();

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

async function findBackupFile(accessToken) {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name='${BACKUP_FILENAME}' and trashed=false`,
    fields: 'files(id,name,modifiedTime,size)',
    pageSize: '1'
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Google Drive lookup failed (${res.status}). ${detail}`.trim());
  }

  const data = await res.json();
  return (data.files && data.files[0]) || null;
}

export async function backupToGoogleDrive(cards, clientId) {
  const accessToken = await requestGoogleAccessToken(clientId);
  const existing = await findBackupFile(accessToken);

  const exportedAt = new Date().toISOString();
  const payload = JSON.stringify({
    app: 'CardVault',
    version: 1,
    exportedAt,
    cards
  });

  if (existing && existing.id) {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: payload
      }
    );

    if (!res.ok) {
      throw new Error(`Google Drive update failed (${res.status}).`);
    }
  } else {
    const boundary = `cardvault_${Date.now()}`;
    const metadata = JSON.stringify({
      name: BACKUP_FILENAME,
      parents: ['appDataFolder']
    });

    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${payload}\r\n` +
      `--${boundary}--`;

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body
      }
    );

    if (!res.ok) {
      throw new Error(`Google Drive upload failed (${res.status}).`);
    }
  }

  setLastCloudSync(exportedAt);
  return { count: cards.length, exportedAt };
}

export async function restoreFromGoogleDrive(clientId) {
  const accessToken = await requestGoogleAccessToken(clientId);
  const existing = await findBackupFile(accessToken);

  if (!existing || !existing.id) {
    throw new Error('No CardVault backup found in your Google Drive yet.');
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
