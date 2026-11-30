-- Same over-broad-grant shape as builds_watchdog (0012, narrowed in 0030): drafts_cleanup
-- and preview_links_cleanup were both FOR ALL TO mobilio_migrator, but
-- cleanup_expired_drafts()/cleanup_expired_editor_preview_links() only ever SELECT
-- (their own inner subquery) and DELETE — neither function ever INSERTs or UPDATEs a
-- row. FOR ALL silently also granted mobilio_migrator INSERT/UPDATE on every already-
-- expired drafts/preview_links row, unused by either function and wider than their job
-- requires.
--
-- Unlike builds_watchdog, this INSERT capability was previously load-bearing for one
-- test's fixture-creation trick (packages/db/test/drafts-rls.integration.test.ts's
-- insertExpiredDirectly inserted an already-expired row directly as migrator, relying
-- on drafts_cleanup's FOR ALL providing an implicit WITH CHECK). That test now creates
-- its already-expired fixture a different way (a real, short-lived expiresAt through
-- the normal token-scoped app insert path, then waiting for it to actually elapse) —
-- no privilege bypass needed at all, so narrowing this policy no longer requires one.
--
-- Same shape as builds_watchdog_select/builds_watchdog_update (0030): FOR SELECT (the
-- subquery) + FOR DELETE (the actual sweep), nothing else.
DROP POLICY "drafts_cleanup" ON "drafts";
--> statement-breakpoint

CREATE POLICY "drafts_cleanup_select" ON "drafts"
  FOR SELECT
  TO mobilio_migrator
  USING ("expires_at" < now());
--> statement-breakpoint

CREATE POLICY "drafts_cleanup_delete" ON "drafts"
  FOR DELETE
  TO mobilio_migrator
  USING ("expires_at" < now());
--> statement-breakpoint

DROP POLICY "preview_links_cleanup" ON "preview_links";
--> statement-breakpoint

CREATE POLICY "preview_links_cleanup_select" ON "preview_links"
  FOR SELECT
  TO mobilio_migrator
  USING ("kind" = 'editor' AND "expires_at" < now());
--> statement-breakpoint

CREATE POLICY "preview_links_cleanup_delete" ON "preview_links"
  FOR DELETE
  TO mobilio_migrator
  USING ("kind" = 'editor' AND "expires_at" < now());
