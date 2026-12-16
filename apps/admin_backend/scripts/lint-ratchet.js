#!/usr/bin/env node
'use strict';

/**
 * Admin backend lint ratchet (issue #510).
 *
 * Runs ESLint in check-only mode over the whole backend tree and compares the
 * per-file problem counts against `scripts/lint-baseline-manifest.txt`.
 *
 * The ratchet fails in both directions, the same shape as
 * `scripts/verify-schema-build.sh`:
 *   - NEW DRIFT: a file exceeds its budget, or a file that has problems is not
 *     in the manifest at all.
 *   - STALE ENTRY: a listed file is at or below its budget (or gone, or clean),
 *     which means the list was not tightened after the debt was paid down.
 *
 * It never writes to the tree. `--print-baseline` only prints the manifest body
 * that the current tree would need, so tightening stays a reviewed edit.
 *
 * Usage:
 *   node scripts/lint-ratchet.js [--root <dir>] [--eslint-json <file>] [--print-baseline]
 */

const fs = require('fs');
const path = require('path');

const LINT_PATTERN = '{src,apps,libs,test}/**/*.ts';
const MANIFEST_NAME = 'lint-baseline-manifest.txt';
const MAX_MESSAGES_PER_FILE = 20;

const MANIFEST_HEADER = [
  '# Admin backend lint baseline for scripts/lint-ratchet.js (issue #510).',
  '#',
  '# The ratchet fails when a listed file exceeds its budget (new drift), when a',
  '# file with problems is MISSING from this list (new drift), and when a listed',
  '# file is below its budget, clean, or gone (a stale entry, which means the',
  '# list was not tightened after the debt was paid down).',
  '#',
  '# Direction: downward only. Tighten or delete a line as the debt is paid, and',
  '# add a budget only with a separately approved baseline decision.',
  '#',
  '# Format, one entry per line, blank lines and # comments ignored:',
  '#',
  '#   <errors> <warnings> <path relative to apps/admin_backend>',
  '#',
  '# admin_backend, and a Toolchain line pinning the toolchain that produced',
  '# it: lint output depends on the locked versions, so a manifest generated',
  '# with other versions fails as a toolchain mismatch instead of as drift.',
  '#',
  '# Regenerate the body with `node scripts/lint-ratchet.js --print-baseline`',
  '# after `npm ci` (the locked toolchain is what CI resolves).',
];

function readPackageVersion(name) {
  try {
    const pkgPath = require.resolve(`${name}/package.json`, {
      paths: [__dirname, path.resolve(__dirname, '..')],
    });
    return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

function describeToolchain() {
  return `eslint ${readPackageVersion(
    'eslint',
  )}, prettier ${readPackageVersion('prettier')}`;
}

function parseArgs(argv) {
  const options = {
    root: path.resolve(__dirname, '..'),
    eslintJson: null,
    printBaseline: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--print-baseline') {
      options.printBaseline = true;
    } else if (arg === '--root' || arg === '--eslint-json') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error(`FAIL: ${arg} needs a value`);
      }
      i += 1;
      if (arg === '--root') {
        options.root = path.resolve(value);
      } else {
        options.eslintJson = path.resolve(value);
      }
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`FAIL: unknown argument: ${arg}`);
    }
  }

  return options;
}

function toRelative(filePath, root) {
  const absolute = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(root, filePath);
  return path.relative(root, absolute).split(path.sep).join('/');
}

async function collectResults(options) {
  if (options.eslintJson) {
    return JSON.parse(fs.readFileSync(options.eslintJson, 'utf8'));
  }

  // Check-only: `fix` is never enabled, so ESLint cannot rewrite the tree.
  const { ESLint } = require('eslint');
  const eslint = new ESLint({ cwd: options.root });
  return eslint.lintFiles([LINT_PATTERN]);
}

function aggregate(results, root) {
  const perFile = new Map();
  let scanned = 0;

  for (const result of results) {
    scanned += 1;
    if (!result.errorCount && !result.warningCount) {
      continue;
    }
    perFile.set(toRelative(result.filePath, root), {
      errors: result.errorCount,
      warnings: result.warningCount,
      messages: Array.isArray(result.messages) ? result.messages : [],
    });
  }

  return { scanned, perFile };
}

function parseManifest(text, manifestPath) {
  const entries = new Map();
  let toolchain = null;

  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      const declared = /^#\s*Toolchain:\s*(.+)$/.exec(trimmed);
      if (declared) {
        toolchain = declared[1].trim();
      }
      return;
    }
    const match = /^(\d+)\s+(\d+)\s+(\S+)$/.exec(trimmed);
    if (!match) {
      throw new Error(
        `FAIL: malformed line ${index + 1} in ${manifestPath}: ${trimmed}`,
      );
    }
    const file = match[3].split(path.sep).join('/');
    if (entries.has(file)) {
      throw new Error(
        `FAIL: duplicate entry for ${file} at line ${index + 1} in ${manifestPath}`,
      );
    }
    entries.set(file, {
      errors: Number(match[1]),
      warnings: Number(match[2]),
      line: index + 1,
    });
  });

  return { entries, toolchain };
}

function compare(actual, manifest) {
  const drift = [];
  const stale = [];

  for (const [file, measured] of [...actual.perFile].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const budget = manifest.get(file);
    if (!budget) {
      drift.push({ file, measured, budget: null });
      continue;
    }
    if (
      measured.errors > budget.errors ||
      measured.warnings > budget.warnings
    ) {
      drift.push({ file, measured, budget });
      continue;
    }
    if (
      measured.errors < budget.errors ||
      measured.warnings < budget.warnings
    ) {
      stale.push({ file, measured, budget, reason: 'below-budget' });
    }
  }

  for (const [file, budget] of [...manifest].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    if (!actual.perFile.has(file)) {
      stale.push({ file, measured: null, budget, reason: 'clean-or-gone' });
    }
  }

  return { drift, stale };
}

function describeDelta(measured, budget, key) {
  return `${key} ${measured[key]} > budget ${budget[key]} (+${
    measured[key] - budget[key]
  })`;
}

function renderDrift(entry) {
  const lines = [];
  const { file, measured, budget } = entry;

  if (!budget) {
    lines.push(
      `  DRIFT: ${file} is not in the baseline manifest: errors ${measured.errors}, warnings ${measured.warnings}`,
    );
  } else {
    const parts = [];
    if (measured.errors > budget.errors) {
      parts.push(describeDelta(measured, budget, 'errors'));
    }
    if (measured.warnings > budget.warnings) {
      parts.push(describeDelta(measured, budget, 'warnings'));
    }
    lines.push(`  DRIFT: ${file} exceeds its budget: ${parts.join(', ')}`);
  }

  const severities = [];
  if (measured.errors > (budget ? budget.errors : 0)) {
    severities.push(2);
  }
  if (measured.warnings > (budget ? budget.warnings : 0)) {
    severities.push(1);
  }

  const offending = measured.messages.filter((message) =>
    severities.includes(message.severity),
  );
  const shown = offending.slice(0, MAX_MESSAGES_PER_FILE);
  for (const message of shown) {
    lines.push(
      `    ${message.line || 0}:${message.column || 0}  ${message.message}  (${
        message.ruleId || 'parse'
      })`,
    );
  }
  if (offending.length > shown.length) {
    lines.push(`    ... and ${offending.length - shown.length} more problem(s)`);
  }

  return lines.join('\n');
}

function renderStale(entry) {
  const { file, measured, budget, reason } = entry;
  if (reason === 'clean-or-gone') {
    return `  STALE: ${file} no longer has lint problems (budget errors ${budget.errors}, warnings ${budget.warnings}) — delete its line from ${MANIFEST_NAME}`;
  }
  return `  STALE: ${file} is below its budget (errors ${measured.errors} < budget ${budget.errors} or warnings ${measured.warnings} < budget ${budget.warnings}) — tighten the line in ${MANIFEST_NAME}`;
}

function renderBaseline(actual) {
  const lines = [
    MANIFEST_HEADER[0],
    `# Toolchain: ${describeToolchain()}`,
    ...MANIFEST_HEADER.slice(1),
  ];
  for (const [file, measured] of [...actual.perFile].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    lines.push(`${measured.errors} ${measured.warnings} ${file}`);
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    process.stdout.write(
      [
        'Usage: node scripts/lint-ratchet.js [--root <dir>] [--eslint-json <file>] [--print-baseline]',
        '',
        'Checks the backend lint baseline manifest without writing to the tree.',
        '  --root <dir>        backend directory to treat as the project root',
        '  --eslint-json <f>   read ESLint JSON output instead of running ESLint',
        '  --print-baseline    print the manifest body for the current tree',
        '',
      ].join('\n'),
    );
    return 0;
  }

  const results = await collectResults(options);
  const actual = aggregate(results, options.root);

  if (options.printBaseline) {
    process.stdout.write(renderBaseline(actual));
    return 0;
  }

  const manifestPath = path.join(options.root, 'scripts', MANIFEST_NAME);
  if (!fs.existsSync(manifestPath)) {
    process.stderr.write(
      `FAIL: lint baseline manifest not found: ${manifestPath}\n`,
    );
    return 1;
  }

  const manifest = parseManifest(
    fs.readFileSync(manifestPath, 'utf8'),
    manifestPath,
  );
  if (manifest.toolchain && manifest.toolchain !== describeToolchain()) {
    process.stderr.write(
      `FAIL: lint baseline toolchain mismatch: the manifest was generated with ${manifest.toolchain}, this run resolved ${describeToolchain()}. Run \`npm ci\` to restore the locked versions, or regenerate the baseline with \`--print-baseline\`.\n`,
    );
    return 1;
  }
  const { drift, stale } = compare(actual, manifest.entries);

  if (drift.length || stale.length) {
    const lines = [];
    if (drift.length) {
      lines.push(
        `FAIL: lint ratchet drifted — ${drift.length} file(s) exceed the baseline:`,
      );
      for (const entry of drift) {
        lines.push(renderDrift(entry));
      }
    }
    if (stale.length) {
      lines.push(
        `FAIL: lint ratchet found ${stale.length} stale manifest entry(ies):`,
      );
      for (const entry of stale) {
        lines.push(renderStale(entry));
      }
    }
    lines.push(
      `Toolchain: ${describeToolchain()}. Lint output depends on the locked versions — run \`npm ci\` before regenerating the baseline.`,
    );
    process.stderr.write(`${lines.join('\n')}\n`);
    return 1;
  }

  let errors = 0;
  let warnings = 0;
  for (const measured of actual.perFile.values()) {
    errors += measured.errors;
    warnings += measured.warnings;
  }
  process.stdout.write(
    `OK: lint ratchet holds — ${actual.scanned} file(s) scanned, ${
      actual.perFile.size
    } at budget, ${errors} error(s), ${warnings} warning(s) [${describeToolchain()}].\n`,
  );
  return 0;
}

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    },
  );
}

module.exports = { parseManifest, compare, aggregate, renderBaseline };
