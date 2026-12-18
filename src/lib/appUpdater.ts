import { getCurrentAppVersion } from './androidBridge';

export const GITHUB_REPO_OWNER = 'Nqam';
export const GITHUB_REPO_NAME = 'sumi-kanji';
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;

const DISMISSED_VERSION_KEY = 'sumi-dismissed-update-version';

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  apkUrl: string | null;
  apkName: string | null;
  apkSizeBytes: number | null;
  releaseNotes: string;
  publishedAt: string | null;
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  body?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, '').split('-')[0].split('+')[0];
}

function isPrerelease(version: string): boolean {
  const cleaned = version.trim().replace(/^v/i, '').split('+')[0];
  return cleaned.includes('-');
}

export function compareSemver(a: string, b: string): number {
  const partsA = normalizeVersion(a)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const partsB = normalizeVersion(b)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = partsA[i] ?? 0;
    const vb = partsB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  const preA = isPrerelease(a);
  const preB = isPrerelease(b);
  if (preA !== preB) {
    return preA ? -1 : 1;
  }
  return 0;
}

export function parseReleaseResponse(
  data: GitHubReleaseResponse,
  currentVersion = getCurrentAppVersion(),
): AppUpdateInfo {
  const rawTag = data.tag_name ?? currentVersion;
  const candidate = normalizeVersion(rawTag);
  const latestVersion = /^\d+(\.\d+){1,2}$/.test(candidate)
    ? candidate
    : normalizeVersion(currentVersion);
  const apkAsset =
    (data.assets ?? []).find((asset) => asset.name?.toLowerCase().endsWith('.apk')) ?? null;

  return {
    currentVersion: normalizeVersion(currentVersion),
    latestVersion,
    hasUpdate: compareSemver(rawTag, currentVersion) > 0,
    releaseUrl: data.html_url || GITHUB_RELEASES_PAGE,
    apkUrl: apkAsset?.browser_download_url ?? null,
    apkName: apkAsset?.name ?? null,
    apkSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
    releaseNotes: (data.body ?? '').trim(),
    publishedAt: data.published_at ?? null,
  };
}

export async function checkForAppUpdate(
  currentVersion = getCurrentAppVersion(),
): Promise<AppUpdateInfo> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Нет подключения к интернету');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(GITHUB_RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.status === 404) {
      return {
        currentVersion: normalizeVersion(currentVersion),
        latestVersion: normalizeVersion(currentVersion),
        hasUpdate: false,
        releaseUrl: GITHUB_RELEASES_PAGE,
        apkUrl: null,
        apkName: null,
        apkSizeBytes: null,
        releaseNotes: '',
        publishedAt: null,
      };
    }

    if (!response.ok) {
      throw new Error(`GitHub API HTTP ${response.status}`);
    }

    const json = (await response.json()) as GitHubReleaseResponse;
    return parseReleaseResponse(json, currentVersion);
  } finally {
    clearTimeout(timeout);
  }
}

export function getDismissedUpdateVersion(): string | null {
  try {
    return localStorage.getItem(DISMISSED_VERSION_KEY);
  } catch {
    return null;
  }
}

export function dismissUpdateVersion(version: string): void {
  try {
    localStorage.setItem(DISMISSED_VERSION_KEY, normalizeVersion(version));
  } catch {
    // ignore
  }
}

export function formatApkSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} МБ`;
}
