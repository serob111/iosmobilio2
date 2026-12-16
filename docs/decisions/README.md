# Decisions

One file per decision: date, decision, why, rejected alternatives. See [[STATUS]] for how
each decision maps to current progress, [[ARCHITECTURE]] for how the implemented ones fit
together.

- [[2026-10-16-shell-react-native-not-capacitor]] — shell on React Native/Expo, not Capacitor.
- [[2026-10-16-ios-first-android-after-beta]] — iOS first, Android after beta.
- [[2026-10-19-hetzner-vps-not-managed-cloud]] — own VPS (Hetzner), not Supabase or AWS.
- [[2026-10-20-multitenancy-postgres-rls]] — multi-tenancy via Postgres RLS, `mobilio_app`/`mobilio_migrator`.
- [[2026-10-23-anonymous-drafts-cookie-claim]] — anonymous drafts via httpOnly cookie, claimed after login.
- [[2026-10-28-preview-proxy-capability-slug]] — preview via capability-slug proxy on its own domain; editor/share split; PSL is the real boundary.
- [[2026-11-20-adhoc-icons-separate-png-js-splash]] — Ad Hoc icons as separate PNGs; brand splash in JS.
- [[2026-11-20-push-direct-apns]] — push notifications direct to APNs, not through Expo's push service.
- [[2026-11-21-repack-not-full-build-for-adhoc]] — repack instead of a full build, for test/Ad Hoc builds.
- [[2026-11-21-design-system-vivid]] — design system: Vivid.
- [[2026-11-22-adhoc-mobilio-account-appstore-client-account]] — test builds on Mobilio's Apple account; App Store publication on the client's own account.
- [[2026-11-22-payment-paddle-merchant-of-record]] — payment via Paddle as Merchant of Record.
- [[2026-11-22-native-features-three-tiers-faceid]] — native features without code, three tiers; Face ID via webcredentials + iCloud Keychain.
- [[2026-11-22-pricing-below-median-proposed]] — pricing slightly below median (proposed, not approved).
- [[2026-11-30-pricing-approved]] — pricing approved: monthly+annual tiers, Test on iPhone credited, turnkey publish fee. Supersedes the proposal above.
- [[2026-11-30-shell-base-native-features-list]] — base-shell native features list (Face ID, social sign-in, scanner, camera, geolocation, review prompt, quick actions, analytics); purchases/ads deferred.
- [[2026-11-30-preview-right-after-shell-and-prod]] — Mobilio Preview moves up right after shell + prod infra, to dogfood App Store review before any client's app.
- [[2026-12-05-min-ios-version-https-callback-gate]] — minimum iOS 15.1; social sign-in's https-callback gated to 17.4+, Safari fallback below that.
- [[2026-12-05-mobilio-preview-appstore-review-requirements]] — Mobilio Preview ships on Mobilio's own Apple account; review strategy for guidelines 4.7, 1.2, 4.2.
- [[2026-12-15-defer-rating-quickactions-analytics-post-launch]] — ratingPrompt/quickActions/analytics move post-launch (superseded in part — see the entry below, which also defers scanner/camera/location from the same Фаза 3).
- [[2026-12-16-launch-scope-ios-android-march]] — launch iOS+Android together, ~mid-March 2027, Starter tier only; supersedes iOS-first-then-Android and the early-Mobilio-Preview sequencing; Фаза 3 narrows to Sentry only.
