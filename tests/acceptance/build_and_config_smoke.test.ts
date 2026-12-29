import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

function readWorkspaceFile(...segments: string[]): string {
  const fullPath = path.join(ROOT_DIR, ...segments);
  expect(fs.existsSync(fullPath), `Expected file to exist: ${fullPath}`).toBe(
    true,
  );
  return fs.readFileSync(fullPath, 'utf8');
}

function collectTsFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Web, Capacitor Play Store & Documentation Smoke Checks', () => {
  it('configures Capacitor 8 securely with androidScheme: https and dist webDir', () => {
    const capacitorConfig = readWorkspaceFile('apps', 'web', 'capacitor.config.ts');
    expect(capacitorConfig).toMatch(/appId\s*:\s*['"]app\.watchbook\.couple['"]/);
    expect(capacitorConfig).toMatch(/webDir\s*:\s*['"]dist['"]/);
    expect(capacitorConfig).toMatch(/androidScheme\s*:\s*['"]https['"]/);

    const webPkgRaw = readWorkspaceFile('apps', 'web', 'package.json');
    const webPkg = JSON.parse(webPkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = {
      ...(webPkg.dependencies ?? {}),
      ...(webPkg.devDependencies ?? {}),
    };
    const capDeps = Object.entries(allDeps).filter(([name]) =>
      name.startsWith('@capacitor/'),
    );
    expect(capDeps.length).toBeGreaterThanOrEqual(4);
    for (const [pkgName, version] of capDeps) {
      expect(
        version,
        `Expected ${pkgName} to stay on Capacitor 8 (^8) for Node 22 compatibility`,
      ).toMatch(/^[\^~]?8(\.|$)/);
    }
  });

  it('conditionally configures vite-plugin-pwa for web only and guards native SW registration', () => {
    const viteConfig = readWorkspaceFile('apps', 'web', 'vite.config.ts');
    expect(viteConfig).toContain('vite-plugin-pwa');
    expect(viteConfig).toContain('BUILD_TARGET');
    expect(viteConfig).toContain('capacitor');

    const srcFiles = collectTsFiles(path.join(ROOT_DIR, 'apps', 'web', 'src'));
    expect(srcFiles.length).toBeGreaterThan(0);
    const combinedSrc = srcFiles
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('\n');
    expect(combinedSrc).toContain('isNativePlatform');
  });

  it('contains generated Capacitor Android native project artifacts under apps/web/android/', () => {
    const requiredAndroidPaths = [
      ['apps', 'web', 'android', 'settings.gradle'],
      ['apps', 'web', 'android', 'build.gradle'],
      ['apps', 'web', 'android', 'gradlew'],
      ['apps', 'web', 'android', 'app', 'build.gradle'],
      ['apps', 'web', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'],
    ];

    for (const segments of requiredAndroidPaths) {
      const fullPath = path.join(ROOT_DIR, ...segments);
      expect(
        fs.existsSync(fullPath),
        `Expected Capacitor Android artifact: ${fullPath}`,
      ).toBe(true);
    }

    const appBuildGradle = readWorkspaceFile(
      'apps',
      'web',
      'android',
      'app',
      'build.gradle',
    );
    expect(appBuildGradle).toContain('app.watchbook.couple');
  });

  it('includes R4 research traceability and Web + Play Store publishing documentation and CI workflows', () => {
    const researchDoc = readWorkspaceFile('docs', 'RESEARCH_AND_REUSE.md');
    for (const keyword of [
      'Cinemeta',
      'TVMaze',
      'JustWatch',
      'WatchHub',
      'Watcharr',
      'Ryot',
      'Yamtrack',
      'MediaTracker',
      'R1',
      'R2',
      'R3',
      'R4',
    ]) {
      expect(researchDoc.toLowerCase()).toContain(keyword.toLowerCase());
    }

    const publishingDoc = readWorkspaceFile('docs', 'PUBLISHING.md');
    for (const keyword of [
      'Play Store',
      '.aab',
      'bundleRelease',
      'android-release.yml',
      'usesCleartextTraffic',
      'VITE_API_BASE_URL',
      'PWA',
      'Docker',
    ]) {
      expect(publishingDoc).toContain(keyword);
    }

    const ciWorkflow = readWorkspaceFile('.github', 'workflows', 'ci.yml');
    expect(ciWorkflow).toContain('npm test');

    const androidWorkflow = readWorkspaceFile(
      '.github',
      'workflows',
      'android-release.yml',
    );
    expect(androidWorkflow).toContain('bundleRelease');
    expect(androidWorkflow).toContain('build:capacitor');
    expect(androidWorkflow).toContain('cap:sync');
  });
});
