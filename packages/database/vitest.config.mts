import { defineConfig } from 'vitest/config';

// Servers run in UTC and developers in Türkiye. A Date that leaks the zone of the process goes
// unnoticed on a UTC machine, so the tests run on the Turkish clock unless told otherwise.
process.env.TZ ??= 'Europe/Istanbul';

export default defineConfig({
  test: {
    environment: 'node',
  },
});
