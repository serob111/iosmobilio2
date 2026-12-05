import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // shell_releases has a partial unique index allowing only one is_active=true row
    // system-wide — repack-job.integration.test.ts and repack-pipeline.integration.test.ts
    // each insert their own active row. Vitest runs test files in parallel by default,
    // and two files racing to both be "the" active release at once is a real,
    // reproducible constraint violation (confirmed by hitting it), not a hypothetical —
    // same category of problem apps/api's own vitest.config.ts already disables file
    // parallelism for (shared external state, not something per-file isolation fixes).
    fileParallelism: false,
  },
});
