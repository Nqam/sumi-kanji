import { execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));

function computeVersionCode(version) {
  const [maj = 1, min = 0, pat = 0] = version
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  return maj * 10000 + min * 100 + pat;
}

const version = pkg.version;
const versionCode = computeVersionCode(version);

console.log(`==> Building Sumi Kanji Web bundle (v${version})...`);
execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });

const distDir = join(rootDir, 'dist');
const androidDir = join(rootDir, 'android');
const assetsTargetDir = join(androidDir, 'app', 'src', 'main', 'assets', 'sumi-kanji');

console.log('==> Syncing dist/ into Android assets...');
rmSync(assetsTargetDir, { recursive: true, force: true });
mkdirSync(assetsTargetDir, { recursive: true });
cpSync(distDir, assetsTargetDir, { recursive: true });

// Ensure local.properties points to the installed Android SDK if not already present
const localPropsPath = join(androidDir, 'local.properties');
if (!existsSync(localPropsPath)) {
  const sdkCandidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : null,
  ].filter(Boolean);
  const foundSdk = sdkCandidates.find((p) => existsSync(p));
  if (foundSdk) {
    const escaped = foundSdk.replace(/\\/g, '\\\\');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(localPropsPath, `sdk.dir=${escaped}\n`, 'utf8');
  }
}

console.log(`==> Assembling Android Release APK (v${version}, code ${versionCode})...`);
const wrapperJar = join('gradle', 'wrapper', 'gradle-wrapper.jar');
execSync(
  `java -Xmx64m -Xms64m -Dorg.gradle.appname=gradlew -cp "${wrapperJar}" org.gradle.wrapper.GradleWrapperMain assembleRelease -PSUMI_VERSION_NAME=${version} -PSUMI_VERSION_CODE=${versionCode}`,
  { cwd: androidDir, stdio: 'inherit' },
);

const apkSource = join(
  androidDir,
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk',
);
if (!existsSync(apkSource)) {
  throw new Error(`Expected APK not found at ${apkSource}`);
}

const releaseDir = join(rootDir, 'release');
mkdirSync(releaseDir, { recursive: true });
const apkDest = join(releaseDir, `sumi-kanji-v${version}.apk`);
copyFileSync(apkSource, apkDest);
console.log(`==> APK ready: ${apkDest}`);
