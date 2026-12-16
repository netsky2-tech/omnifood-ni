#!/usr/bin/env node
'use strict';

/**
 * Admin backend PostgreSQL error-signature allowlist (issue #956).
 *
 * Extracts every `ERROR:` message the Postgres container emitted (a
 * `docker logs` dump in CI, the seeded GitHub run log locally), normalizes
 * each message and classifies it into a stable `kind + identifier` key, then
 * compares the resulting SET of signatures against the reviewed allowlist
 * `test/db/expected-db-errors.json`.
 *
 * The comparison is a ratchet in both directions, the same shape as
 * `scripts/lint-ratchet.js` and `scripts/verify-schema-build.sh`:
 *   - UNDECLARED: a signature the log emits that the allowlist does not list.
 *   - STALE: an allowlist entry the log no longer emits (for example a
 *     negative test that was deleted), which means the list was not
 *     regenerated after the change.
 *
 * It never writes to the tree. `--update` rewrites the manifest explicitly
 * (never automatically) and derives a `file:line` reference for new
 * signatures by scanning `test/` and `src/` for the `toThrow`/`rejects`
 * assertion that carries the identifier or the normalized text (nearby
 * lines); unresolved ones are recorded as `"unresolved"` for manual review.
 * A second pass for the still-unresolved signatures searches the literal
 * fragments left over after splitting the text on the normalization
 * placeholders (`<n>`, `<uuid>`, `<v>` — or the identifier pieces of the
 * structured kinds), so messages whose source emits `%` placeholders or
 * different literal values still resolve; a fragment match that lands
 * nowhere near an assertion does not resolve. The checker's own behavior
 * spec is excluded from the scan, so its fixture strings can never
 * self-reference as a producing assertion.
 * `--print` prints the manifest body that `--update` would write without
 * touching the tree.
 *
 * Usage:
 *   node scripts/db-error-signatures.js [--log <file>] [--manifest <file>]
 *                                       [--root <dir>] [--update] [--print]
 */

const fs = require('fs');
const path = require('path');

const MANIFEST_NAME = 'expected-db-errors.json';
const DEFAULT_LOG_NAME = 'postgres-container.log';
const REFERENCE_SCAN_DIRS = ['test', 'src'];
const REFERENCE_WINDOW = 5;
const REFERENCE_UNRESOLVED = 'unresolved';
const ASSERTION_RE = /\.\s*toThrow\s*\(|\.toThrow\b|\.rejects\b/;
// The checker's own behavior spec embeds a fixture string for every test
// case; scanning it would let those strings resolve references to the spec
// itself instead of the test that actually produces the error.
const SELF_SPEC_PATH = path.resolve(
  __dirname,
  '..',
  'src',
  'core',
  'app',
  'db-error-signatures.spec.ts',
);
const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const QUOTED_RE = /'[^']*'/g;
const STANDALONE_NUMBER_RE = /(?<![A-Za-z_])[0-9]+(?![A-Za-z_])/g;
const AT_CHARACTER_RE = / at character \d+/g;
const POSTGRES_MAJOR_RE = /starting PostgreSQL (\d+)\./;
const ERROR_MARKER = 'ERROR:';

/**
 * An `ERROR:` line only counts when it carries the PostgreSQL process prefix
 * (default `log_line_prefix` `%m [%p] `: `YYYY-MM-DD HH:MM:SS[.ms] TZ [pid]
 * ERROR:`). Application log lines that merely contain `ERROR:` text (for
 * example a Nest `code=PERSISTENCE_ERROR: ...` WARN) and other levels
 * (`STATEMENT:` / `DETAIL:` / `HINT:` / `LOCATION:` / `CONTEXT:` / `LOG:` /
 * `FATAL:` / `WARNING:`) never match — even when their text contains
 * `ERROR:` literally. The prefix search runs anywhere in the line, so both
 * the raw `docker logs` format and the GitHub run-log format (where the PG
 * prefix is embedded after the runner prefix) are covered.
 */
const PG_ERROR_PREFIX_RE =
  /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)? \S+ \[\d+\] ERROR:/;

function parseArgs(argv) {
  const options = {
    root: path.resolve(__dirname, '..'),
    log: null,
    manifest: null,
    update: false,
    print: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--update') {
      options.update = true;
    } else if (arg === '--print') {
      options.print = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--log' || arg === '--manifest' || arg === '--root') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error(`FAIL: ${arg} needs a value`);
      }
      i += 1;
      if (arg === '--root') {
        options.root = path.resolve(value);
      } else if (arg === '--log') {
        options.log = value === '-' ? '-' : path.resolve(value);
      } else {
        options.manifest = path.resolve(value);
      }
    } else {
      throw new Error(`FAIL: unknown argument: ${arg}`);
    }
  }

  if (options.update && options.print) {
    throw new Error('FAIL: --update and --print are mutually exclusive');
  }

  return options;
}

function toRelative(filePath, root) {
  const absolute = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(root, filePath);
  return path.relative(root, absolute).split(path.sep).join('/');
}

/**
 * Takes a log line and returns the raw text after a PostgreSQL-prefixed
 * `ERROR:` marker (ANSI codes intact). Lines without the PG process prefix
 * — including application `ERROR:` text and `STATEMENT:` / `DETAIL:` /
 * `HINT:` continuation lines whose SQL contains `ERROR:` literally — yield
 * null.
 */
function cutErrorMessage(line) {
  const match = PG_ERROR_PREFIX_RE.exec(line);
  if (!match) {
    return null;
  }
  // match[0] ends with the literal `ERROR:` marker; everything after it is
  // the raw message.
  return line.slice(match.index + match[0].length);
}

/**
 * Normalization (issue #956 decision D3): strip ANSI codes, collapse
 * whitespace, drop the ` at character <n>` suffix, replace UUIDs with
 * `<uuid>` (before the number pass — an earlier number pass would shatter
 * UUIDs and identifiers like `ck_loyalty_tx_v2_shape_residual`), replace
 * `'...'` literals with `'<v>'`, and replace standalone numbers (`(?<![A-Za
 * -z_])[0-9]+(?![A-Za-z_])`) with `<n>` so digits inside identifiers survive.
 */
function normalize(raw) {
  return raw
    .replace(ANSI_RE, '')
    .replace(/\s+/g, ' ')
    .replace(AT_CHARACTER_RE, '')
    .replace(UUID_RE, '<uuid>')
    .replace(QUOTED_RE, "'<v>'")
    .replace(STANDALONE_NUMBER_RE, '<n>')
    .trim();
}

/**
 * Stable key `kind + identifier` (issue #956 decision D4). Everything the
 * structured kinds do not cover falls back to `guard:<normalized text>`.
 */
function classify(normalized) {
  let match;
  if (
    (match = /^new row violates row-level security policy \(USING expression\) for table "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    return `rls_using:${match[1]}`;
  }
  if (
    (match = /^new row violates row-level security policy for table "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    return `rls:${match[1]}`;
  }
  if (
    (match = /^new row for relation "([^"]+)" violates check constraint "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    return `check:${match[1]}.${match[2]}`;
  }
  if (
    (match = /^check constraint "([^"]+)" of relation "([^"]+)" is violated by some row$/.exec(
      normalized,
    ))
  ) {
    return `check_existing:${match[2]}.${match[1]}`;
  }
  if (
    (match = /^duplicate key value violates unique constraint "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    return `unique:${match[1]}`;
  }
  if (
    (match = /^insert or update on table "([^"]+)" violates foreign key constraint "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    return `fk:${match[1]}.${match[2]}`;
  }
  if (
    (match = /^update or delete on table "([^"]+)" violates foreign key constraint "([^"]+)" on table "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    return `fk_delete:${match[1]}.${match[2]}->${match[3]}`;
  }
  if (
    (match = /^null value in column "([^"]+)" of relation "([^"]+)" violates not-null constraint$/.exec(
      normalized,
    ))
  ) {
    return `not_null:${match[2]}.${match[1]}`;
  }
  if ((match = /^relation "([^"]+)" does not exist$/.exec(normalized))) {
    return `missing_relation:${match[1]}`;
  }
  if ((match = /^column (\S+) does not exist$/.exec(normalized))) {
    return `missing_column:${match[1]}`;
  }
  if ((match = /^function (\S+) does not exist$/.exec(normalized))) {
    return `missing_function:${match[1]}`;
  }
  if ((match = /^permission denied for table (\S+)$/.exec(normalized))) {
    return `permission:${match[1]}`;
  }
  if (/^invalid input syntax for type uuid/.test(normalized)) {
    return 'invalid_input:uuid';
  }
  if (/^invalid input value for enum/.test(normalized)) {
    return 'invalid_input:enum';
  }
  if (
    normalized ===
    'current transaction is aborted, commands ignored until end of transaction block'
  ) {
    return 'aborted_transaction';
  }
  if (
    normalized ===
    'could not serialize access due to read/write dependencies among transactions'
  ) {
    return 'serialization_failure';
  }
  return `guard:${normalized}`;
}

/**
 * Parses a full log dump into the Postgres major version and the raw
 * `ERROR:` messages in order.
 */
function parseLog(text) {
  let postgresMajor = null;
  const messages = [];
  const distinctRaw = new Set();

  for (const line of text.split(/\r?\n/)) {
    if (postgresMajor === null) {
      const version = POSTGRES_MAJOR_RE.exec(line);
      if (version) {
        postgresMajor = Number(version[1]);
      }
    }
    const message = cutErrorMessage(line);
    if (message === null) {
      continue;
    }
    distinctRaw.add(message);
    messages.push(message);
  }

  return {
    postgresMajor,
    messages,
    distinctRawCount: distinctRaw.size,
  };
}

function readLogText(logPath) {
  if (logPath === '-') {
    return fs.readFileSync(0, 'utf8');
  }
  if (!fs.existsSync(logPath)) {
    throw new Error(`FAIL: log file not found: ${logPath}`);
  }
  try {
    return fs.readFileSync(logPath, 'utf8');
  } catch (error) {
    throw new Error(
      `FAIL: cannot read log file ${logPath}: ${error.message}`,
    );
  }
}

/**
 * Validates and loads the allowlist manifest (issue #956 decision D2):
 * malformed JSON, a missing numeric `postgresMajor`, a non-array `errors`
 * or a duplicate/malformed entry all fail closed. An entry may carry
 * `"optional": true` (non-deterministic emission, for example the SSI
 * serialization family): it is satisfied whether the signature appears or
 * not — its absence is NOT stale. Anything other than absent/false/true
 * fails closed.
 */
function loadManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`FAIL: db error manifest not found: ${manifestPath}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `FAIL: malformed db error manifest JSON: ${manifestPath}: ${error.message}`,
    );
  }

  if (
    !parsed ||
    typeof parsed.postgresMajor !== 'number' ||
    !Number.isInteger(parsed.postgresMajor)
  ) {
    throw new Error(
      `FAIL: db error manifest must declare an integer "postgresMajor": ${manifestPath}`,
    );
  }
  if (!Array.isArray(parsed.errors)) {
    throw new Error(
      `FAIL: db error manifest "errors" must be an array: ${manifestPath}`,
    );
  }

  const entries = new Map();
  parsed.errors.forEach((entry, index) => {
    if (
      !entry ||
      typeof entry.signature !== 'string' ||
      !entry.signature ||
      typeof entry.reference !== 'string' ||
      !entry.reference
    ) {
      throw new Error(
        `FAIL: malformed db error manifest entry at index ${index}: ${manifestPath}`,
      );
    }
    if (
      entry.optional !== undefined &&
      entry.optional !== false &&
      entry.optional !== true
    ) {
      throw new Error(
        `FAIL: malformed db error manifest entry at index ${index}: "optional" must be true or false: ${manifestPath}`,
      );
    }
    if (entries.has(entry.signature)) {
      throw new Error(
        `FAIL: duplicate signature in db error manifest: ${entry.signature}`,
      );
    }
    entries.set(entry.signature, {
      reference: entry.reference,
      optional: entry.optional === true,
    });
  });

  return { postgresMajor: parsed.postgresMajor, entries };
}

/**
 * Compares the observed signature set against the manifest (a ratchet in
 * both directions). Optional entries are satisfied whether they appear or
 * not; their absence is never stale.
 */
function compareSignatures(observed, manifestEntries) {
  const undeclared = [];
  for (const [signature, info] of [...observed].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    if (!manifestEntries.has(signature)) {
      undeclared.push({ signature, ...info });
    }
  }

  const stale = [];
  for (const [signature, entry] of [...manifestEntries].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    if (!observed.has(signature) && !entry.optional) {
      stale.push(signature);
    }
  }

  return { undeclared, stale };
}

function collectSourceFiles(dir, out) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(entryPath, out);
    } else if (/\.(ts|js)$/.test(entry.name)) {
      out.push(entryPath);
    }
  }
  return out;
}

function buildSourceIndex(root) {
  const index = [];
  for (const dirName of REFERENCE_SCAN_DIRS) {
    const files = collectSourceFiles(path.join(root, dirName), []).sort();
    for (const filePath of files) {
      if (filePath === SELF_SPEC_PATH) {
        continue;
      }
      index.push({
        rel: toRelative(filePath, root),
        lines: fs.readFileSync(filePath, 'utf8').split(/\r?\n/),
      });
    }
  }
  return index;
}

/**
 * Search terms for the assertion that produces a signature (issue #956
 * decision D5): the identifiers extracted by the classification first, then
 * the normalized text. Caller appends the raw message variants last.
 */
function referenceTerms(signature, normalized) {
  const terms = [];
  const add = (value) => {
    if (value && !terms.includes(value)) {
      terms.push(value);
    }
  };
  let match;
  if (
    (match = /^new row violates row-level security policy \(USING expression\) for table "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    add(match[1]);
  } else if (
    (match = /^new row violates row-level security policy for table "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    add(match[1]);
  } else if (
    (match = /^new row for relation "([^"]+)" violates check constraint "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    add(match[2]);
  } else if (
    (match = /^check constraint "([^"]+)" of relation "([^"]+)" is violated by some row$/.exec(
      normalized,
    ))
  ) {
    add(match[1]);
  } else if (
    (match = /^duplicate key value violates unique constraint "([^"]+)"$/.exec(
      normalized,
    ))
  ) {
    add(match[1]);
  } else if (
    (match = /^(?:insert or update|update or delete) on table "([^"]+)" violates foreign key constraint "([^"]+)"(?: on table "([^"]+)")?$/.exec(
      normalized,
    ))
  ) {
    add(match[2]);
  } else if (
    (match = /^null value in column "([^"]+)" of relation "([^"]+)" violates not-null constraint$/.exec(
      normalized,
    ))
  ) {
    add(match[1]);
    add(match[2]);
  } else if (
    (match = /^relation "([^"]+)" does not exist$/.exec(normalized)) ||
    (match = /^(?:column|function) (\S+) does not exist$/.exec(normalized)) ||
    (match = /^permission denied for table (\S+)$/.exec(normalized))
  ) {
    add(match[1]);
  }
  add(normalized);
  return terms;
}

/**
 * Finds the `file:line` of the `toThrow`/`rejects` assertion that carries
 * one of the search terms, allowing the identifier and the assertion to be
 * a few lines apart.
 */
function findReference(sourceIndex, terms) {
  for (const term of terms) {
    for (const file of sourceIndex) {
      for (let i = 0; i < file.lines.length; i += 1) {
        if (!file.lines[i].includes(term)) {
          continue;
        }
        const from = Math.max(0, i - REFERENCE_WINDOW);
        const to = Math.min(file.lines.length - 1, i + REFERENCE_WINDOW);
        for (let j = from; j <= to; j += 1) {
          if (ASSERTION_RE.test(file.lines[j])) {
            return `${file.rel}:${j + 1}`;
          }
        }
      }
    }
  }
  return null;
}

/**
 * Literal fragments for the second reference pass (fallback for signatures
 * the first pass cannot resolve): for `guard:` (and kind-less signatures)
 * the normalized text split on the normalization placeholders; for the
 * structured kinds the identifier pieces of the signature itself. Only
 * fragments of at least 12 characters are specific enough to search for,
 * and longest first.
 */
function fragmentTerms(signature, normalized) {
  const kindEnd = signature.indexOf(':');
  const pieces =
    kindEnd === -1 || signature.slice(0, kindEnd) === 'guard'
      ? normalized.split(/<(?:n|uuid|v)>/)
      : signature
          .slice(kindEnd + 1)
          .replace(/[.>]+/g, ' ')
          .split(/\s+/);
  const terms = [];
  for (const raw of pieces) {
    const term = raw.trim();
    if (term.length >= 12 && !terms.includes(term)) {
      terms.push(term);
    }
  }
  return terms.sort((a, b) => b.length - a.length);
}

/**
 * Second reference pass: search the literal fragments for a match whose
 * same file holds a `toThrow`/`rejects` assertion within the line window.
 * A fragment match that lands nowhere near an assertion does not resolve.
 */
function findFragmentReference(sourceIndex, fragments) {
  for (const fragment of fragments) {
    for (const file of sourceIndex) {
      for (let i = 0; i < file.lines.length; i += 1) {
        if (!file.lines[i].includes(fragment)) {
          continue;
        }
        const from = Math.max(0, i - REFERENCE_WINDOW);
        const to = Math.min(file.lines.length - 1, i + REFERENCE_WINDOW);
        for (let j = from; j <= to; j += 1) {
          if (ASSERTION_RE.test(file.lines[j])) {
            return `${file.rel}:${j + 1}`;
          }
        }
      }
    }
  }
  return null;
}

function renderManifest(postgresMajor, errors) {
  return `${JSON.stringify({ postgresMajor, errors }, null, 2)}\n`;
}

function observeSignatures(parsed) {
  const observed = new Map();
  for (const raw of parsed.messages) {
    const normalized = normalize(raw);
    const signature = classify(normalized);
    const info = observed.get(signature);
    if (info) {
      info.count += 1;
      const trimmed = raw.trim();
      if (!info.raws.includes(trimmed)) {
        info.raws.push(trimmed);
      }
    } else {
      observed.set(signature, {
        count: 1,
        normalized,
        raws: [raw.trim()],
      });
    }
  }
  return observed;
}

function buildEntries(options, parsed, observed, existingEntries) {
  const sourceIndex = buildSourceIndex(options.root);
  const entries = [];
  let resolved = 0;
  let unresolved = 0;
  let preserved = 0;
  const keptSignatures = new Set();

  for (const [signature, info] of [...observed].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const existing = existingEntries.get(signature);
    if (existing !== undefined) {
      const entry = { signature, reference: existing.reference };
      if (existing.optional) {
        entry.optional = true;
      }
      entries.push(entry);
      preserved += 1;
      keptSignatures.add(signature);
      continue;
    }
    const terms = [
      ...referenceTerms(signature, info.normalized),
      ...info.raws,
    ];
    const reference = findReference(sourceIndex, terms);
    if (reference !== null) {
      entries.push({ signature, reference });
      resolved += 1;
      continue;
    }
    const fragmentReference = findFragmentReference(
      sourceIndex,
      fragmentTerms(signature, info.normalized),
    );
    if (fragmentReference === null) {
      entries.push({ signature, reference: REFERENCE_UNRESOLVED });
      unresolved += 1;
    } else {
      entries.push({ signature, reference: fragmentReference });
      resolved += 1;
    }
  }

  // Existing OPTIONAL entries that the current log does not emit are KEPT
  // (never dropped): regenerating on a run where a non-deterministic error
  // did not occur must not delete its declaration.
  for (const [signature, existing] of existingEntries) {
    if (!keptSignatures.has(signature) && existing.optional) {
      entries.push({ signature, reference: existing.reference, optional: true });
      preserved += 1;
    }
  }

  entries.sort((a, b) => (a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0));

  return { entries, resolved, unresolved, preserved };
}

function run(options) {
  const logPath =
    options.log === '-' || options.log !== null
      ? options.log
      : path.join(options.root, DEFAULT_LOG_NAME);
  const manifestPath =
    options.manifest === null
      ? path.join(options.root, 'test', 'db', MANIFEST_NAME)
      : options.manifest;

  const logText = readLogText(logPath);
  const parsed = parseLog(logText);
  if (parsed.messages.length === 0) {
    throw new Error(
      `FAIL: log contains no '${ERROR_MARKER}' lines: ${
        logPath === '-' ? '<stdin>' : logPath
      }`,
    );
  }
  if (parsed.postgresMajor === null) {
    throw new Error(
      `FAIL: log does not contain a 'starting PostgreSQL <major>.' line: ${
        logPath === '-' ? '<stdin>' : logPath
      }`,
    );
  }

  const observed = observeSignatures(parsed);

  if (options.print || options.update) {
    let existingEntries = new Map();
    if (options.update && fs.existsSync(manifestPath)) {
      existingEntries = loadManifest(manifestPath).entries;
    }
    const { entries, resolved, unresolved, preserved } = buildEntries(
      options,
      parsed,
      observed,
      existingEntries,
    );
    const body = renderManifest(parsed.postgresMajor, entries);
    if (options.print) {
      process.stdout.write(body);
      return 0;
    }
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, body);
    process.stdout.write(
      `OK: db error allowlist updated — wrote ${entries.length} signature(s) to ${toRelative(
        manifestPath,
        options.root,
      )} (${resolved} resolved, ${unresolved} unresolved, ${preserved} preserved).\n`,
    );
    return 0;
  }

  const manifest = loadManifest(manifestPath);
  if (manifest.postgresMajor !== parsed.postgresMajor) {
    throw new Error(
      `FAIL: postgresMajor mismatch: manifest declares ${manifest.postgresMajor}, log reports ${parsed.postgresMajor}.`,
    );
  }

  const { undeclared, stale } = compareSignatures(
    observed,
    manifest.entries,
  );

  if (undeclared.length || stale.length) {
    const lines = [];
    if (undeclared.length) {
      lines.push(
        `FAIL: undeclared db error signature(s) — ${undeclared.length}:`,
      );
      for (const info of undeclared) {
        lines.push(
          `  UNDECLARED: ${info.signature} (observed ${info.count} time(s), latest: "${info.raws[info.raws.length - 1]}")`,
        );
      }
    }
    if (stale.length) {
      lines.push(`FAIL: stale allowlist entry/entries — ${stale.length}:`);
      for (const signature of stale) {
        lines.push(`  STALE: ${signature}`);
      }
    }
    process.stderr.write(`${lines.join('\n')}\n`);
    return 1;
  }

  process.stdout.write(
    `OK: db error allowlist holds — ${parsed.messages.length} ERROR line(s), ${parsed.distinctRawCount} distinct message(s), ${observed.size} signature(s), ${manifest.entries.size} declared, postgresMajor ${parsed.postgresMajor}.\n`,
  );
  return 0;
}

function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    process.stdout.write(
      [
        'Usage: node scripts/db-error-signatures.js [--log <file>] [--manifest <file>] [--root <dir>] [--update] [--print]',
        '',
        'Compares the PostgreSQL error signatures in the container log against',
        'the reviewed allowlist test/db/expected-db-errors.json (issue #956).',
        '  --log <file>        log dump to parse; `-` reads stdin (default:',
        '                      <root>/postgres-container.log, the docker logs',
        '                      dump the CI step writes)',
        '  --manifest <file>   allowlist file (default:',
        `                      <root>/test/db/${MANIFEST_NAME})`,
        '  --root <dir>        backend directory to treat as the project root',
        '  --update            explicitly rewrite the allowlist from the log,',
        '                      deriving references for new signatures from the',
        '                      toThrow/rejects assertions in test/ and src/',
        '                      (full text first, then literal fragments), keeping',
        '                      the existing references for known signatures',
        '  --print             print the manifest body derived from the log,',
        '                      without touching the tree',
        '',
      ].join('\n'),
    );
    return 0;
  }

  return run(options);
}

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  parseArgs,
  cutErrorMessage,
  normalize,
  classify,
  parseLog,
  loadManifest,
  compareSignatures,
  referenceTerms,
  findReference,
  fragmentTerms,
  findFragmentReference,
  renderManifest,
  observeSignatures,
};
