import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redact } from '../cli/render.js';

describe('security', () => {
  it('redacts long hex runs unless explicitly allowed', () => {
    const raw = `0x${'ab'.repeat(40)}`;
    expect(redact(`send failed ${raw}`)).toBe('send failed [REDACTED_HEX]');
    expect(redact(`tx ${raw}`, [raw])).toBe(`tx ${raw}`);
    expect(redact('short 0xdeadbeef stays')).toBe('short 0xdeadbeef stays');
  });

  it('repo secret scan is clean', () => {
    const out = execFileSync('node', ['scripts/secret-scan.mjs', '.'], { encoding: 'utf8' });
    expect(out).toContain('clean');
  });

  it('flags a planted key without printing it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sponsorproof-scan-'));
    const fake = `0x${'cd'.repeat(32)}`;
    fs.writeFileSync(path.join(dir, 'leak.txt'), `PRIVATE_KEY_TEST=${fake}\n`);
    let failed = false;
    let output = '';
    try {
      execFileSync('node', ['scripts/secret-scan.mjs', dir], { encoding: 'utf8' });
    } catch (err) {
      failed = true;
      const e = err as { stdout?: string; stderr?: string };
      output = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    expect(failed).toBe(true);
    expect(output).not.toContain(fake);
    expect(output).toContain('secret-assignment');
  });
});
