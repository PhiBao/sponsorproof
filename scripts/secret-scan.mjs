#!/usr/bin/env node
// Secret scanner for submission safety. Never prints a matched secret.
// Usage: node scripts/secret-scan.mjs [dir]   exit 0 clean, 1 findings, 2 usage
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] ?? '.');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'coverage', '.wrangler', 'warmup-artifacts', 'reports']);
const SKIP_FILES = new Set(['cohort_75.env', '.env']);
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.woff', '.woff2', '.ttf', '.pdf', '.ico', '.zip']);
const ENV_SECRET_NAMES = ['PRIVATE_KEY_A', 'PRIVATE_KEY_B', 'PRIVATE_KEY_C', 'PRIVATE_KEY_WARMUP', 'MNEMONIC', 'SEED_PHRASE'];

const ASSIGNMENT = /(PRIVATE_KEY|SECRET_KEY|MNEMONIC|SEED_PHRASE|API_KEY)[A-Z0-9_]*\s*[:=]\s*['"]?(?:0x)?[0-9a-fA-F]{32,}/;
const BARE_64_HEX = /\b[0-9a-fA-F]{64}\b/;

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      if (SKIP_FILES.has(entry.name) || entry.name.startsWith('.env')) continue;
      if (SKIP_EXT.has(path.extname(entry.name).toLowerCase())) continue;
      yield path.join(dir, entry.name);
    }
  }
}

export function scanText(text, file, actualSecrets = []) {
  const findings = [];
  text.split('\n').forEach((line, i) => {
    if (ASSIGNMENT.test(line)) findings.push({ file, line: i + 1, rule: 'secret-assignment' });
    if (BARE_64_HEX.test(line)) findings.push({ file, line: i + 1, rule: 'bare-64-hex' });
    for (const secret of actualSecrets) {
      if (secret && line.includes(secret)) findings.push({ file, line: i + 1, rule: 'known-cohort-key' });
    }
  });
  return findings;
}

function trackedSecretFiles() {
  try {
    const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n');
    return tracked.filter((f) => f && f !== '.env.example' && (f === 'cohort_75.env' || /(^|\/)\.env($|\.)/.test(f)));
  } catch {
    return [];
  }
}

function main() {
  if (!fs.existsSync(ROOT)) {
    console.error(`no such directory: ${ROOT}`);
    process.exit(2);
  }
  const actualSecrets = ENV_SECRET_NAMES.map((n) => process.env[n]).filter((v) => v && v.length >= 32);
  const findings = [];
  for (const file of walk(ROOT)) {
    const buf = fs.readFileSync(file);
    if (buf.includes(0)) continue;
    const rel = path.relative(ROOT, file);
    findings.push(...scanText(buf.toString('utf8'), rel, actualSecrets));
  }
  for (const f of trackedSecretFiles()) findings.push({ file: f, line: 0, rule: 'git-tracked-secret-file' });

  if (findings.length) {
    console.error(`secret scan: ${findings.length} finding(s) in ${ROOT}`);
    for (const f of findings) console.error(`  ${f.file}:${f.line}  ${f.rule}  [value redacted]`);
    process.exit(1);
  }
  console.log(`secret scan: clean (${ROOT})`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
