# Launch scope: iOS + Android together, ~mid-March, Starter tier only

**Date:** 2026-12-16 — owner decision; no single implementing commit (a plan/scope change,
not a code change), though it immediately narrows stage-4 Фаза 3 to Sentry-only (see
`0b1ea46`) and supersedes several earlier decisions' sequencing below.

**Decision:** Launch publicly on both iOS and Android together, ~mid-March 2027. Scope for
that launch:

- **Ships:** Preview, the project editor, native features on **both** platforms — biometric
  app lock, sign-in via a saved device credential (`webcredentials` + iCloud Keychain on iOS,
  Credential Manager + Digital Asset Links on Android), social sign-in, deep links — App Store
  publication (tested via TestFlight) and Google Play publication (tested via internal
  testing), both on the **client's own** developer account (no Mobilio-account Ad Hoc step in
  this path), push notifications (APNs + FCM), payment for the **Starter** tier only
  (`PLANS.launch` in `packages/config/src/plans.ts` — $29/mo or $199/yr, see
  [[2026-11-30-pricing-approved]]) via Paddle, production infrastructure, and legal pages.
- **Deferred to after launch:** Ad Hoc distribution and no-Apple-account testing (the
  `testOnIphone` plan's whole value proposition), Mobilio Preview, scanner, camera uploads,
  geolocation, behavior-based and per-user-targeted push (`behaviorPush`/`personalPush`),
  analytics, the rating prompt, Quick Actions, in-app purchases, ads, the Growth and Agency
  tiers, and TV platforms (tvOS/Android TV — no code or decision for these existed before
  now; recorded here only as explicitly out of scope).
- Repack and the Ad Hoc build pipeline (`packages/repacker`, `RepackRunner`, `build-ipa.yml`)
  are **not removed** — they're needed again once Ad Hoc/no-account testing and Mobilio
  Preview come back post-launch. Nothing in this decision asks for deleting that code; it
  simply isn't developed further for now.
- Schedule (supersedes the 2026-12-05 schedule in [[STATUS]]):
  1. iOS shell — by 2026-12-23
  2. Android shell + Android build — 2026-12-24 – 2027-01-09
  3. Production infrastructure — 2027-01-12 – 2027-01-16
  4. App Store + Google Play publication (client accounts) — 2027-01-19 – 2027-02-06
  5. Push (APNs + FCM) — 2027-02-09 – 2027-02-16
  6. Paddle — 2027-02-16 – 2027-02-23
  7. Device verification — 2027-02-23 – 2027-03-06
  8. Launch — ~mid-March 2027

**Why:** A single combined iOS+Android launch, straight onto each client's own store
listing, reaches real users sooner than the previous plan's path through Mobilio Preview and
Ad Hoc distribution first — those two exist to de-risk App Review and let a client test
without owning an Apple account yet, which matters more once there's time to spend on them,
not before a first launch. Scoping payment to Starter-only avoids building Paddle pricing/
billing for tiers (Growth, Agency) nothing has sold yet. Scanner/camera/geolocation and the
engagement features (rating prompt, Quick Actions, analytics) all cost real implementation
time (App Privacy work, native modules, a public ingest endpoint) without being required to
pass App Review or for a client to successfully publish and use their app.

**Rejected / superseded:**
- [[2026-10-16-ios-first-android-after-beta]] — iOS-only through Ad Hoc/App Store, Android
  after beta. Superseded: both platforms now ship together for this launch.
- [[2026-11-30-preview-right-after-shell-and-prod]] — Mobilio Preview moved up right after
  shell + prod, to dogfood App Store review early. Superseded: Mobilio Preview is deferred
  past this launch entirely; dogfooding review happens via the client-account TestFlight/
  internal-testing path instead.
- [[2026-11-22-adhoc-mobilio-account-appstore-client-account]] is not reversed (Ad Hoc still
  exists, still signs under Mobilio's account, when it comes back post-launch) but its Ad Hoc
  half is **not on the critical path** for this launch — only the "publish under the client's
  own account" half is.
- [[2026-12-15-defer-rating-quickactions-analytics-post-launch]] — not reversed, folded into
  this decision's deferred list (ratingPrompt/quickActions/analytics were already deferred;
  this decision additionally defers scanner/cameraUploads/location the same way, and sets
  the actual launch date/scope those deferrals were made in service of).

See [[STATUS]], [[stage-4-shell]], [[2026-11-30-pricing-approved]],
[[2026-11-22-native-features-three-tiers-faceid]].
