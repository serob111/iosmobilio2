# Base-shell native features list: Face ID, social sign-in, scanner, camera, geolocation, review prompt, quick actions, analytics

**Date:** 2026-11-30 — no implementing commit yet (no tier-gating or Face ID code exists in
the repo as of this writing, same as [[2026-11-22-native-features-three-tiers-faceid]]).

**Decision:** The following native capabilities ship in every repacked app's base shell —
tier 1 of [[2026-11-22-native-features-three-tiers-faceid]]'s three-tier model ("a button
exposed in the shell with no extra setup"), concretized here with the actual feature list —
toggled per-project via config, not gated behind a pricing plan:

- Face ID — device lock (app-open biometric gate) and sign-in via `webcredentials` + iCloud
  Keychain (mechanism already decided in [[2026-11-22-native-features-three-tiers-faceid]]).
- Sign-in via Google / Apple / Facebook.
- Barcode/QR scanner.
- Camera and photo library access.
- Geolocation.
- "Request a review" prompt (native App Store rating prompt).
- Quick Actions (iOS home-screen long-press shortcuts).
- Analytics.

In-app purchases and advertising are explicitly deferred — not part of this base-shell set,
no tier assigned yet.

The authoritative, current status of each feature's implementation lives in
`packages/config/src/plans.ts` (maintained on `design-web`, not here) — this decision
records *what was decided to ship in the base tier*, not an implementation progress log;
don't duplicate that file's contents here as it changes.

**Why:** Clients are website owners, not app developers — the whole point of
[[2026-11-22-native-features-three-tiers-faceid]]'s tiering was to let zero-setup features
ship free of client effort. This list is the owner's approved set of "zero-setup" features
for the initial release; purchases/ads need more product/legal thought (payment processor
choice, ad network terms) and are pushed to a later decision rather than guessed at now.

**Rejected:** Gating these specific features behind a paid plan tier — rejected; they ship
in the base shell for every project regardless of plan, consistent with the tier-1
definition already decided.

See [[STATUS]], [[2026-11-22-native-features-three-tiers-faceid]], [[2026-11-30-pricing-approved]].
