# Minimum iOS deployment target 15.1; social sign-in's https-callback gated to 17.4+

**Date:** 2026-12-05 — no implementing commit yet (`stage-4` Фаза 1, schema/infra phase;
`app.config.ts`'s `ios.deploymentTarget` isn't set yet, this decision is made ahead of that).

**Decision:** The base shell's overall iOS deployment target is **15.1** — broad device
reach, matching the practical floor of Expo SDK 57 / React Native's New Architecture at
this repo's pinned versions (`expo ~57.0.0`, `react-native 0.86.3`). This is a decision made
ahead of a real Xcode project existing, not yet confirmed against an actual
`ios/Podfile`'s `platform :ios` line — Фаза 5 ("new base + verification", building
`shell-v0.2.0`) must check the real prebuilt value and correct this decision if it differs.

Every native feature's own minimum sits at or below 15.1 **except one**: using an `https`
(not custom-scheme) callback URL with `ASWebAuthenticationSession` — the mechanism Фаза 2's
social sign-in (`socialSignIn`) uses so the callback lands on the client's own domain
instead of a custom URL scheme — needs **iOS 17.4+**. Rather than raising the whole app's
floor to 17.4 (cutting off every user on an older-but-still-supported iOS for the sake of
one feature), `socialSignIn`'s implementation gates itself at runtime: below 17.4, it skips
`ASWebAuthenticationSession` entirely and opens the provider's sign-in URL directly in the
system browser (`expo-web-browser`), with a clear in-app message — not a crash, not a silent
no-op.

Every other feature in this stage's scope has no stricter floor: `LocalAuthentication`
(Face ID lock/sign-in), `expo-camera` (scanner/camera uploads), `expo-location`,
`expo-store-review` (rating prompt), Home Screen Quick Actions, and WKWebView's own
`webcredentials`/AutoFill (Face ID sign-in) have all been available well below iOS 15.1 — so
none of them need their own runtime gate, only `socialSignIn`'s https-callback path does.

**Why:** `https`-scheme callbacks for `ASWebAuthenticationSession` (`ASWebAuthenticationSession.Callback.https`)
were added in iOS 17.4 — a hard platform floor Фаза 2's implementation has to respect
one way or another. A custom-URL-scheme callback would work on older iOS too, but routes
the callback through the *app's* scheme instead of the client's own domain, which is a
weaker trust signal to the identity provider and to the user (the user is sent back to
"mobilio://..." rather than their own site) — worth keeping as the primary path and only
falling back for the minority of devices below 17.4, not using the weaker scheme
everywhere just to avoid a version check.

**Rejected:** Raising the whole app's deployment target to 17.4 — rejected as needlessly
narrowing the install base for every feature, not just social sign-in, to solve one
feature's constraint. A custom-URL-scheme callback for every device (ignoring the https
option entirely) — rejected for the trust/UX reason above; kept only as the actual
fallback behavior on pre-17.4 devices, not the default.

See [[STATUS]], [[2026-11-22-native-features-three-tiers-faceid]],
[[2026-11-30-shell-base-native-features-list]].
