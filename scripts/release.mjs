#!/usr/bin/env node
/**
 * Watchbook Release & Bilingual Changelog Generator
 *
 * Usage:
 *   npm run release                # auto-bump (minor if feat, else patch)
 *   npm run release:patch          # bump patch (1.2.0 -> 1.2.1)
 *   npm run release:minor          # bump minor (1.2.0 -> 1.3.0)
 *   npm run release:major          # bump major (1.2.0 -> 2.0.0)
 *   node scripts/release.mjs --version 1.3.0 --commit
 *   node scripts/release.mjs --dry-run
 *   node scripts/release.mjs --no-ai
 */

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = resolve(__dirname, '..');
const CHANGELOG_PATH = resolve(ROOT_DIR, 'apps/web/src/data/changelog.json');
const ROOT_PKG_PATH = resolve(ROOT_DIR, 'package.json');
const WEB_PKG_PATH = resolve(ROOT_DIR, 'apps/web/package.json');

function loadEnvFallback() {
  const envPath = resolve(ROOT_DIR, '.env');
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function parseArgs(argv) {
  const opts = {
    bump: 'auto',
    version: null,
    titlePt: null,
    titleEn: null,
    dryRun: false,
    noAi: false,
    commit: false,
    autoCommitIfClean: false,
    includeAll: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === 'patch' || arg === 'minor' || arg === 'major') {
      opts.bump = arg;
    } else if (arg === '--version' && argv[i + 1]) {
      opts.version = argv[++i].replace(/^v/i, '').trim();
    } else if (arg === '--title-pt' && argv[i + 1]) {
      opts.titlePt = argv[++i].trim();
    } else if (arg === '--title-en' && argv[i + 1]) {
      opts.titleEn = argv[++i].trim();
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--no-ai') {
      opts.noAi = true;
    } else if (arg === '--commit') {
      opts.commit = true;
    } else if (arg === '--auto-commit-if-clean') {
      opts.autoCommitIfClean = true;
    } else if (arg === '--all') {
      opts.includeAll = true;
    }
  }
  return opts;
}

function git(cmd) {
  return execSync(`git ${cmd}`, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function commitExists(ref) {
  if (!ref) return false;
  try {
    git(`cat-file -e ${ref}`);
    return true;
  } catch {
    return false;
  }
}

function isWorkingTreeClean() {
  try {
    return git('status --porcelain').length === 0;
  } catch {
    return false;
  }
}

function getLastChangelogTouchCommit() {
  try {
    const hash = git(
      'log -n 1 --format="%h" -- apps/web/src/data/changelog.json',
    );
    return hash || null;
  } catch {
    return null;
  }
}

function isAncestor(olderRef, newerRef) {
  if (!olderRef || !newerRef) return false;
  try {
    git(`merge-base --is-ancestor ${olderRef} ${newerRef}`);
    return true;
  } catch {
    return false;
  }
}
function bumpSemver(current, bumpType) {
  const parts = current
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const [major = 1, minor = 0, patch = 0] = parts;
  if (bumpType === 'major') return `${major + 1}.0.0`;
  if (bumpType === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function parseConventionalCommit(subject) {
  const match = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/i.exec(subject.trim());
  if (!match) {
    return {
      rawType: 'other',
      scope: null,
      breaking: false,
      description: subject.trim(),
    };
  }
  return {
    rawType: match[1].toLowerCase(),
    scope: match[2]?.trim() || null,
    breaking: Boolean(match[3]),
    description: match[4].trim(),
  };
}

function mapChangeType(rawType) {
  if (rawType === 'feat') return 'feat';
  if (rawType === 'fix') return 'fix';
  if (rawType === 'perf' || rawType === 'refactor' || rawType === 'style') {
    return 'improvement';
  }
  return null;
}

function sentenceCase(text) {
  if (!text) return '';
  const trimmed = text.trim();
  const capped = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

async function generateBilingualNotesWithAI(commits, nextVersion) {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!geminiKey && !openaiKey) return null;

  const commitList = commits.map((c) => `- ${c.subject}`).join('\n');
  const prompt = `You write user-facing release notes for the Watchbook app (movies & series watchlist, calendar scheduler, library discovery).
Given these git commits for version v${nextVersion}, produce concise, friendly, non-technical changelog entries in BOTH Brazilian Portuguese ("pt-BR") and English ("en").
Group related commits into clear user-facing bullet points (1 to 6 bullets). Even if the changes are small fixes or minor adjustments, ALWAYS include at least 1 clear bullet describing what improved.

Commits:
${commitList}

Respond ONLY with valid JSON matching this exact schema (no markdown fences):
{
  "title": { "pt-BR": "Short catchy release title in PT-BR", "en": "Short catchy release title in English" },
  "changes": [
    { "type": "feat" | "improvement" | "fix", "pt-BR": "Clear user-facing sentence in PT-BR.", "en": "Clear user-facing sentence in English." }
  ]
}`;

  try {
    let rawText = '';

    if (geminiKey) {
      const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = await res.json();
      rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    } else if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          temperature: 0.2,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
      const data = await res.json();
      rawText = data?.choices?.[0]?.message?.content ?? '';
    }

    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    const parsed = JSON.parse(cleaned);

    if (
      parsed?.title?.['pt-BR'] &&
      parsed?.title?.en &&
      Array.isArray(parsed?.changes) &&
      parsed.changes.length > 0
    ) {
      const validTypes = new Set(['feat', 'improvement', 'fix']);
      const changes = parsed.changes
        .filter((c) => c?.['pt-BR'] && c?.en)
        .map((c) => ({
          type: validTypes.has(c.type) ? c.type : 'improvement',
          'pt-BR': String(c['pt-BR']).trim(),
          en: String(c.en).trim(),
        }));
      if (changes.length > 0) {
        return {
          title: {
            'pt-BR': String(parsed.title['pt-BR']).trim(),
            en: String(parsed.title.en).trim(),
          },
          changes,
        };
      }
    }
  } catch (err) {
    console.warn(
      `[release] AI summary skipped (${err instanceof Error ? err.message : String(err)}). Using commit-based draft.`,
    );
  }
  return null;
}

function buildFallbackNotes(commits, nextVersion, includeAll) {
  const changes = [];

  for (const commit of commits) {
    if (commit.subject.startsWith('chore(release):')) continue;
    const parsed = parseConventionalCommit(commit.subject);
    const mapped = mapChangeType(parsed.rawType);
    if (!mapped && !includeAll) continue;

    const type = mapped ?? 'improvement';
    const text = sentenceCase(parsed.description);
    changes.push({
      type,
      'pt-BR': text,
      en: text,
    });
  }

  if (changes.length === 0) {
    for (const commit of commits) {
      if (commit.subject.startsWith('chore(release):')) continue;
      const parsed = parseConventionalCommit(commit.subject);
      const text = sentenceCase(parsed.description);
      changes.push({
        type: 'improvement',
        'pt-BR': text,
        en: text,
      });
    }
  }

  if (changes.length === 0) {
    changes.push({
      type: 'improvement',
      'pt-BR': 'Melhorias gerais de estabilidade e desempenho.',
      en: 'General stability and performance improvements.',
    });
  }

  return {
    title: {
      'pt-BR': `Atualização v${nextVersion}`,
      en: `Update v${nextVersion}`,
    },
    changes,
  };
}

function updatePackageVersion(pkgPath, nextVersion) {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  pkg.version = nextVersion;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

async function main() {
  loadEnvFallback();
  const opts = parseArgs(process.argv.slice(2));

  const existing = JSON.parse(readFileSync(CHANGELOG_PATH, 'utf8'));
  const latest = existing[0];
  const currentVersion = latest?.version ?? '1.0.0';
  const recordedCommit = latest?.commit ?? null;
  const changelogTouchCommit = getLastChangelogTouchCommit();

  // Pick the most recent baseline commit so manual changelog updates don't trigger a duplicate bump
  let baseCommit = commitExists(recordedCommit) ? recordedCommit : null;
  if (
    changelogTouchCommit &&
    (!baseCommit || isAncestor(baseCommit, changelogTouchCommit))
  ) {
    baseCommit = changelogTouchCommit;
  }

  const headHash = git('rev-parse --short HEAD');
  const treeWasClean = isWorkingTreeClean();

  const range = baseCommit ? `${baseCommit}..HEAD` : 'HEAD';
  const rawLog = git(`log ${range} --no-merges --format="%h|%s"`);
  const commits = rawLog
    ? rawLog
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const idx = line.indexOf('|');
          return {
            hash: line.slice(0, idx),
            subject: line.slice(idx + 1),
          };
        })
        .filter((c) => !c.subject.startsWith('chore(release):'))
    : [];

  if (commits.length === 0 && !opts.version) {
    console.log(
      `[release] Changelog is already up to date at v${currentVersion} (no new commits since ${baseCommit ?? 'start'}).`,
    );
    process.exit(0);
  }

  let bump = opts.bump;
  if (bump === 'auto') {
    const parsedCommits = commits.map((c) => parseConventionalCommit(c.subject));
    if (parsedCommits.some((c) => c.breaking)) {
      bump = 'major';
    } else if (parsedCommits.some((c) => c.rawType === 'feat')) {
      bump = 'minor';
    } else {
      bump = 'patch';
    }
  }

  const nextVersion = opts.version ?? bumpSemver(currentVersion, bump);
  const today = new Date().toISOString().slice(0, 10);

  console.log(
    `[release] Preparing v${nextVersion} (from v${currentVersion}, ${commits.length} commit(s))...`,
  );

  let notes = null;
  if (!opts.noAi && commits.length > 0) {
    notes = await generateBilingualNotesWithAI(commits, nextVersion);
  }
  if (!notes) {
    notes = buildFallbackNotes(commits, nextVersion, opts.includeAll);
  }

  if (opts.titlePt) notes.title['pt-BR'] = opts.titlePt;
  if (opts.titleEn) notes.title.en = opts.titleEn;

  const newRelease = {
    version: nextVersion,
    date: today,
    commit: headHash,
    title: notes.title,
    changes: notes.changes,
  };

  if (opts.dryRun) {
    console.log('\n[release] Dry-run preview (no files modified):\n');
    console.log(JSON.stringify(newRelease, null, 2));
    return;
  }

  const updated = [
    newRelease,
    ...existing.filter((r) => r.version !== nextVersion),
  ];

  writeFileSync(CHANGELOG_PATH, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
  updatePackageVersion(WEB_PKG_PATH, nextVersion);
  updatePackageVersion(ROOT_PKG_PATH, nextVersion);

  console.log(`[release] Updated apps/web/src/data/changelog.json -> v${nextVersion}`);
  console.log(`[release] Synced version in package.json and apps/web/package.json`);

  const shouldCommit = opts.commit || (opts.autoCommitIfClean && treeWasClean);

  if (shouldCommit) {
    git('add apps/web/src/data/changelog.json package.json apps/web/package.json');
    git(`commit -m "chore(release): v${nextVersion}"`);
    try {
      git(`tag -a v${nextVersion} -m "Release v${nextVersion}"`);
    } catch {
      // Tag may already exist if re-releasing the same version
    }
    console.log(`[release] Created commit and git tag v${nextVersion}`);
  } else {
    console.log(
      `[release] Updated changelog locally (working tree had uncommitted changes). Remember to commit apps/web/src/data/changelog.json when ready.`,
    );
  }
}

main().catch((err) => {
  console.error('[release] Failed:', err);
  process.exit(1);
});
