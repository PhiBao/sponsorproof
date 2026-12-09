import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

type ValidateFn = ((data: unknown) => boolean) & { errors?: unknown };
interface AjvInstance { compile(schema: object): ValidateFn }

const require = createRequire(import.meta.url);
const AjvCtor = require('ajv') as new (opts?: object) => AjvInstance;
const ajv = new AjvCtor({ allErrors: true, strict: false });
const root = path.join(import.meta.dirname, '..');

const cases = [
  { schema: 'docs/schemas/attribution.schema.json', data: 'test/fixtures/attribution-declined.json' },
  { schema: 'docs/schemas/preflight-verdict.schema.json', data: 'test/fixtures/preflight-verdict.json' },
];

describe('output schemas', () => {
  for (const c of cases) {
    it(`${path.basename(c.data)} matches ${path.basename(c.schema)}`, () => {
      const schema = JSON.parse(fs.readFileSync(path.join(root, c.schema), 'utf8')) as object;
      const data = JSON.parse(fs.readFileSync(path.join(root, c.data), 'utf8')) as object;
      const validate = ajv.compile(schema);
      const ok = validate(data);
      expect(ok, JSON.stringify(validate.errors, null, 2)).toBe(true);
    });
  }

  it('rejects a malformed attribution', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(root, cases[0]!.schema), 'utf8')) as object;
    const validate = new AjvCtor({ allErrors: true, strict: false }).compile(schema);
    expect(validate({ found: true, classification: 'NOPE' })).toBe(false);
  });
});
