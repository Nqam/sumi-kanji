import type { BackupPayload } from '../types/kanji';
import { androidStartGoogleOAuth, isAndroidApp } from './androidBridge';
import { normalizeBackupPayload } from './storage';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const TOKEN_STORAGE_KEY = 'sumi-gdrive-token';
const CONNECTED_FLAG_KEY = 'sumi-gdrive-connected';

interface TokenRecord {
  accessToken: string;
  expiresAt: number;
}

export interface DriveFolder {
  id: string;
  name: string;
}

export interface DriveFileRef {
  id: string;
  name: string;
  modifiedTime?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: { access_token?: string; expires_in?: number; error?: string }) => void;
          }) => {
            requestAccessToken: (opts?: { prompt?: string }) => void;
          };
          revoke: (token: string, done: () => void) => void;
        };
      };
    };
  }
}

let gisLoadPromise: Promise<void> | null = null;

export function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Не удалось загрузить Google Identity Services (проверьте интернет)'));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

export function getCachedDriveToken(): string | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw) as TokenRecord;
    if (rec.accessToken && Date.now() < rec.expiresAt - 30_000) {
      return rec.accessToken;
    }
  } catch {
    // ignore
  }
  return null;
}

function saveDriveToken(token: string, expiresInSec = 3600): void {
  const rec: TokenRecord = {
    accessToken: token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(rec));
    localStorage.setItem(CONNECTED_FLAG_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function isDrivePreviouslyConnected(): boolean {
  return localStorage.getItem(CONNECTED_FLAG_KEY) === '1';
}

export function disconnectDrive(): void {
  const tok = getCachedDriveToken();
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(CONNECTED_FLAG_KEY);
  if (tok && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(tok, () => {});
    } catch {
      // ignore
    }
  }
}

export async function requestDriveToken(
  clientId: string,
  silent = false
): Promise<string> {
  const cached = getCachedDriveToken();
  if (cached) return cached;

  if (!clientId.trim()) {
    throw new Error('Укажите Google OAuth Client ID в настройках.');
  }

  if (isAndroidApp()) {
    if (silent) {
      throw new Error('Требуется вход в Google Диск');
    }
    const res = await androidStartGoogleOAuth(clientId.trim());
    saveDriveToken(res.accessToken, res.expiresIn || 3600);
    return res.accessToken;
  }

  await loadGisScript();

  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google OAuth клиент недоступен'));
      return;
    }

    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || 'Авторизация Google Диска отменена'));
          return;
        }
        saveDriveToken(resp.access_token, resp.expires_in || 3600);
        resolve(resp.access_token);
      },
    });

    client.requestAccessToken({ prompt: silent ? '' : 'consent' });
  });
}

async function parseDriveError(resp: Response, fallback: string): Promise<string> {
  try {
    const data = (await resp.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string; message?: string }> };
    };
    const msg = data?.error?.message || '';
    const reason = data?.error?.errors?.[0]?.reason || '';
    const combined = `${reason} ${msg}`.toLowerCase();
    if (
      combined.includes('accessnotconfigured') ||
      combined.includes('has not been used') ||
      combined.includes('api has not been used') ||
      combined.includes('is disabled')
    ) {
      return 'Google Drive API не включён в Google Cloud Console. Включите «Google Drive API» в разделе APIs & Services → Library и повторите через минуту.';
    }
    if (
      combined.includes('insufficientpermissions') ||
      combined.includes('insufficient authentication scopes')
    ) {
      return 'Не выданы права на Google Диск. Нажмите «Отключить», подключитесь заново и поставьте галочку доступа к Google Диску.';
    }
    if (msg) return `${fallback} (${resp.status}): ${msg}`;
  } catch {
    // ignore non-JSON body
  }
  return `${fallback} (${resp.status})`;
}

async function driveFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  if (resp.status === 401) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    throw new Error('Сессия Google Диска истекла — подключитесь повторно');
  }
  return resp;
}

export async function listDriveFolders(token: string): Promise<DriveFolder[]> {
  const q = encodeURIComponent(
    "mimeType = 'application/vnd.google-apps.folder' and trashed = false"
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&orderBy=name&pageSize=50`;
  const resp = await driveFetch(url, token);
  if (!resp.ok) throw new Error(await parseDriveError(resp, 'Ошибка получения папок Drive'));
  const data = (await resp.json()) as { files?: DriveFolder[] };
  return [{ id: 'root', name: 'Мой диск (корень)' }, ...(data.files || [])];
}

export async function createDriveFolder(token: string, name: string): Promise<DriveFolder> {
  const resp = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: name.trim() || 'Sumi Kanji',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!resp.ok) throw new Error(await parseDriveError(resp, 'Не удалось создать папку'));
  return (await resp.json()) as DriveFolder;
}

export async function listDriveBackupFiles(
  token: string,
  folderId?: string
): Promise<DriveFileRef[]> {
  const parts = ["mimeType = 'application/json'", 'trashed = false'];
  if (folderId && folderId !== 'root') {
    parts.push(`'${folderId}' in parents`);
  }
  const q = encodeURIComponent(parts.join(' and '));
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=25`;
  const resp = await driveFetch(url, token);
  if (!resp.ok) throw new Error(await parseDriveError(resp, 'Ошибка списка файлов Drive'));
  const data = (await resp.json()) as { files?: DriveFileRef[] };
  return data.files || [];
}

export async function readDriveBackup(token: string, fileId: string): Promise<BackupPayload | null> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const resp = await driveFetch(url, token);
  if (!resp.ok) {
    if (resp.status === 404) return null;
    throw new Error(await parseDriveError(resp, 'Ошибка чтения файла Drive'));
  }
  const json = await resp.json();
  return normalizeBackupPayload(json);
}

export async function findDriveFileByName(
  token: string,
  folderId: string,
  fileName: string
): Promise<DriveFileRef | null> {
  const safeName = fileName.replace(/'/g, "\\'");
  const parentClause = folderId && folderId !== 'root' ? `'${folderId}' in parents` : `'root' in parents`;
  const q = encodeURIComponent(`name = '${safeName}' and ${parentClause} and trashed = false`);
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=1`;
  const resp = await driveFetch(url, token);
  if (!resp.ok) return null;
  const data = (await resp.json()) as { files?: DriveFileRef[] };
  return data.files?.[0] || null;
}

export async function writeDriveBackup(
  token: string,
  opts: { fileId?: string; folderId?: string; fileName: string },
  payload: BackupPayload
): Promise<DriveFileRef> {
  let targetFileId = opts.fileId;
  const folderId = opts.folderId || 'root';
  const fileName = opts.fileName || 'sumi-kanji-backup.json';

  if (!targetFileId) {
    const existing = await findDriveFileByName(token, folderId, fileName);
    if (existing) targetFileId = existing.id;
  }

  const boundary = 'sumi_kanji_boundary_' + Date.now();
  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType: 'application/json',
  };
  if (!targetFileId && folderId && folderId !== 'root') {
    metadata.parents = [folderId];
  }

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(payload, null, 2)}\r\n` +
    `--${boundary}--`;

  const uploadUrl = targetFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(targetFileId)}?uploadType=multipart&fields=id,name,modifiedTime`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime`;

  let resp = await driveFetch(uploadUrl, token, {
    method: targetFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  // Self-heal if user manually deleted the backup file on Google Drive
  if (resp.status === 404 && targetFileId) {
    const createMetadata: Record<string, unknown> = {
      name: fileName,
      mimeType: 'application/json',
    };
    if (folderId && folderId !== 'root') {
      createMetadata.parents = [folderId];
    }
    const createBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(createMetadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(payload, null, 2)}\r\n` +
      `--${boundary}--`;
    resp = await driveFetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime',
      token,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: createBody,
      }
    );
  }

  if (!resp.ok) {
    throw new Error(await parseDriveError(resp, 'Ошибка сохранения на Google Диск'));
  }
  return (await resp.json()) as DriveFileRef;
}
