# Defer ratingPrompt, quickActions, analytics to post-launch

**Date:** 2026-12-15 — owner's instruction kicking off stage-4 Фаза 3's reduced scope,
implemented the same day (dependency removal + plan/STATUS update).

**Decision:** Фаза 3 of stage-4 ("Оболочка") ships only scanner, cameraUploads,
location, and shell Sentry. `ratingPrompt` (expo-store-review), `quickActions`
(expo-quick-actions), and `analytics` (anonymous install/open/page_view ingest) move to
a post-launch phase — not implemented in `apps/shell` for now. `config.features`' schema
for all three stays exactly as Фаза 1 shipped it (`RatingPromptFeatureSchema`,
`QuickActionsFeatureSchema`, `AnalyticsFeatureSchema` in
[packages/config/src/features.ts](../../packages/config/src/features.ts)) — a project can
still have these fields in its config, they just do nothing in the shell yet. The
`expo-store-review` and `expo-quick-actions` dependencies are removed from
`apps/shell/package.json` (added, not yet committed, ahead of this decision — see
STATUS.md's Фаза 3 entry) so unused native modules don't ship in the base `.ipa`; they'll
be re-added when this work actually starts.

**Why:** None of the three are required to pass App Store review or to ship a working
app — `ratingPrompt` is a retention nicety Apple itself rate-limits, `quickActions` is a
home-screen-icon convenience, and `analytics` needs its own API ingest endpoint + App
Privacy disclosure work that's more naturally done once there's real usage to measure.
Keeping them out of this phase shortens the path to `shell-v0.2.0` and the production/
Mobilio Preview work that's gating the Feb launch (see [[STATUS]]'s plan). Keeping the
schema (rather than deleting the fields) avoids a config-shape break and
`test/features-catalog-sync.test.ts` churn for functionality that's coming back, not
going away.

**Rejected:** Shipping all of Фаза 3 as originally scoped in
[[stage-4-shell]] — rejected because it adds real work (App Privacy manifest entries for
analytics, a public ingest endpoint + rate limiting, an Apple-rate-limit-aware prompt
scheduler, a Quick Actions native module) with no launch-blocking payoff, pushing out the
Feb target for features that aren't on the review-readiness checklist.

See [[STATUS]], [[stage-4-shell]], [[2026-11-30-shell-base-native-features-list]].
