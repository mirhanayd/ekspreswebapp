import { describe, expect, it } from 'vitest';
import { assertLocalDatabase } from '../src/local-only.js';

describe('the guard on demo data and simulated positions', () => {
  it.each([
    'postgres://user:secret@localhost:5432/ekspres_db',
    'postgres://user:secret@127.0.0.1:5432/ci_test_db',
    'postgres://user:secret@[::1]:5432/ekspres_db',
  ])('lets a local database through', (url) => {
    expect(() => assertLocalDatabase(url, 'demo reset')).not.toThrow();
  });

  it.each([
    'postgres://user:secret@ep-quiet-moon.eu-central-1.aws.neon.tech/ekspres_staging',
    'postgres://user:secret@10.0.0.5:5432/ekspres_db',
    'postgres://user:secret@localhost.example.com/ekspres_db',
    'postgres://user:secret@localhost:5432/ekspres_PROD',
  ])('stops everything else, without repeating the address', (url) => {
    expect(() => assertLocalDatabase(url, 'demo reset')).toThrow(
      /^SAFETY GUARD: demo reset is allowed only for a local non-production database\.$/,
    );
  });

  it('asks for the address when there is none', () => {
    expect(() => assertLocalDatabase(undefined, 'demo reset')).toThrow('DATABASE_URL is not set');
  });
});
