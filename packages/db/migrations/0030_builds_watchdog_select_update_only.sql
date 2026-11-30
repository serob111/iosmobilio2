-- builds_watchdog (0012_builds_watchdog.sql) was FOR ALL TO mobilio_migrator — meant to
-- cover (a) the SELECT needed by fail_stuck_builds' own inner subquery
-- (WHERE builds.id IN (SELECT b.id FROM builds b WHERE ...)) and (b) the UPDATE that
-- actually sweeps a stuck row to 'failed', with USING re-checked against the resulting
-- row (see 0012's comment on why 'failed' has to stay in the USING set). FOR ALL also
-- silently handed mobilio_migrator DELETE (and INSERT) on every row with
-- status IN ('queued','building','failed') *in every org*, which fail_stuck_builds never
-- uses — and which turned out to be a live bug, not just a theoretical widening: the
-- repack worker's own integration tests clean up their builds fixtures via migrator,
-- inside a tenant context, with an unscoped `delete(builds)` — scoped to that test's own
-- org_id under builds_org_isolation (0004), but ALSO matched by builds_watchdog's
-- status-only USING clause, which has no org_id condition at all. Permissive policies
-- for the same role OR together, so the unscoped delete reached every org's queued/
-- building/failed row, not just the test's own — and vitest running integration test
-- files in parallel against the same live Postgres meant one file's cleanup could, and
-- did, delete a *different* file's build mid-flight, surfacing as the intermittent
-- "Build <id> not found" failures.
--
-- Fix: drop FOR ALL, replace with exactly the two commands the function needs — same
-- shape as builds_token_select/builds_token_update (0009/0011) for the same reason
-- (Postgres policies target ALL or one command; this intentionally excludes DELETE and
-- INSERT so mobilio_migrator can no longer remove or fabricate a build row through this
-- policy, only observe and transition a genuinely stuck one).
DROP POLICY "builds_watchdog" ON "builds";
--> statement-breakpoint

CREATE POLICY "builds_watchdog_select" ON "builds"
  FOR SELECT
  TO mobilio_migrator
  USING ("status" IN ('queued', 'building', 'failed'));
--> statement-breakpoint

-- WITH CHECK matches 0012's original USING exactly (including 'failed', so the function's
-- own queued/building -> failed transition still re-validates under this policy) — this
-- migration only removes DELETE/INSERT, the UPDATE path itself is unchanged.
CREATE POLICY "builds_watchdog_update" ON "builds"
  FOR UPDATE
  TO mobilio_migrator
  USING ("status" IN ('queued', 'building', 'failed'))
  WITH CHECK ("status" IN ('queued', 'building', 'failed'));
