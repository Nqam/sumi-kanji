import { describe, expect, it } from 'vitest';
import { compareSemver, normalizeVersion, parseReleaseResponse } from '../appUpdater';

describe('appUpdater', () => {
  it('normalizes version tags with v prefix and suffixes', () => {
    expect(normalizeVersion('v1.2.3')).toBe('1.2.3');
    expect(normalizeVersion(' 1.0.0-beta.1 ')).toBe('1.0.0');
  });

  it('compares semver versions accurately', () => {
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
    expect(compareSemver('v1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('v2.0.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.0.0', 'v1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1);
    expect(compareSemver('1.2.0', '1.2.0-beta.1')).toBe(1);
    expect(compareSemver('1.2.0-beta.1', '1.2.0')).toBe(-1);
  });

  it('parses GitHub release payload and extracts APK asset', () => {
    const info = parseReleaseResponse(
      {
        tag_name: 'v1.1.0',
        html_url: 'https://github.com/Nqam/sumi-kanji/releases/tag/v1.1.0',
        body: 'Добавлен новый режим',
        published_at: '2026-12-06T12:00:00Z',
        assets: [
          {
            name: 'checksums.txt',
            browser_download_url: 'https://example.com/checksums.txt',
            size: 120,
          },
          {
            name: 'sumi-kanji-v1.1.0.apk',
            browser_download_url: 'https://example.com/sumi-kanji-v1.1.0.apk',
            size: 8_500_000,
          },
        ],
      },
      '1.0.0',
    );

    expect(info.hasUpdate).toBe(true);
    expect(info.latestVersion).toBe('1.1.0');
    expect(info.apkName).toBe('sumi-kanji-v1.1.0.apk');
    expect(info.apkUrl).toBe('https://example.com/sumi-kanji-v1.1.0.apk');
    expect(info.apkSizeBytes).toBe(8_500_000);
  });

  it('reports no update when release tag matches current version', () => {
    const info = parseReleaseResponse(
      {
        tag_name: 'v1.0.0',
        assets: [],
      },
      '1.0.0',
    );
    expect(info.hasUpdate).toBe(false);
    expect(info.apkUrl).toBeNull();
  });
});
