/// <reference types="node" />
import { describe, expect, it } from 'vitest';

import { findSecrets } from '../scripts/secret-patterns.mjs';

function jwt(payload: object) {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.c2lnbmF0dXJlc2lnbmF0dXJl`;
}

describe('static build secret scan', () => {
  it('allows the public project URL and publishable key', () => {
    const text = 'const u="https://fhardgtsnacrrlndmtkn.supabase.co",k="sb_publishable_1DT1zOfGx-IhWrnXlJ_fwg";';
    expect(findSecrets(text)).toEqual([]);
  });
  it('allows a legacy anon JWT', () => {
    expect(findSecrets(`k="${jwt({ iss: 'supabase', role: 'anon' })}"`)).toEqual([]);
  });
  it('flags a service_role JWT', () => {
    const found = findSecrets(`k="${jwt({ iss: 'supabase', role: 'service_role' })}"`);
    expect(found.map((f: { name: string }) => f.name)).toContain('Supabase service_role JWT');
  });
  it('flags Supabase secret keys, Claude keys, private keys and DB URLs', () => {
    const text = [
      'sb_secret_ABCDEFGHIJKLMNOP',
      'sk-ant-api03-ABCDEFGHIJKLMNOP',
      '-----BEGIN PRIVATE KEY-----',
      'postgresql://postgres:hunter2@db.example.supabase.co:5432/postgres',
    ].join('\n');
    expect(findSecrets(text)).toHaveLength(4);
  });
  it('never echoes a whole secret', () => {
    const [f] = findSecrets('sb_secret_ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(f.sample.length).toBeLessThan(20);
  });
});
