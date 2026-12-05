# Mobilio Preview ships on the Mobilio App Store account; review strategy for 4.7, 1.2, 4.2

**Date:** 2026-12-05 — no implementing commit yet (Mobilio Preview itself is plan item 3,
scheduled after this stage; this records the review strategy decided ahead of building it,
same status as [[2026-11-30-preview-right-after-shell-and-prod]], which this doc narrows).

**Decision:** Mobilio Preview — the one shared, generic shell binary that lets anyone scan a
project's capability-slug and preview that client's site as a native-feeling app, without a
per-client repack — is submitted to the App Store on **Mobilio's own** Apple Developer
account (not a client's), immediately after this stage (shell native features) and
production infrastructure are done, per [[2026-11-30-preview-right-after-shell-and-prod]]'s
schedule. It's the first time *any* Mobilio-built app goes through Apple App Review, so this
submission dogfoods the review process before a client's does.

Three App Review guidelines are the ones Mobilio Preview specifically has to satisfy, given
what kind of app it structurally is (one binary, remote/arbitrary web content via a
capability slug, no content Mobilio itself authors or vets up front):

- **4.7 (mini apps/games/HTML5 via WebKit):** Preview's entire purpose is rendering
  arbitrary client sites through a `WKWebView` — this *is* the 4.7 category Apple expects
  such an app to be, not an accidental resemblance to it. Needs: content actually delivered
  through WebKit (already true — `apps/shell/src/components/WebViewScreen.tsx`), an age
  rating that reflects the *worst-case* content reachable through any capability slug (since
  Mobilio doesn't pre-vet every client site), and no access to functionality beyond what's
  reviewable as part of this one binary.
- **1.2 (User-Generated Content):** a client's website, previewed through someone else's
  capability slug, is UGC from Apple's perspective — Preview needs a way to report
  objectionable content, a mechanism to act on reports (block/hide a specific preview, not
  just the reporting UI), published terms the user agrees content must comply with, and a
  way to block/ban an abusive publisher's previews. (`apps/web`'s existing abuse-report
  mailto link, `NEXT_PUBLIC_ABUSE_EMAIL`, is a start but not sufficient alone for 1.2 — a
  real moderation path, not just an inbox, is still open work for the Mobilio Preview build
  phase, not this stage.)
- **Reviewable without an account:** Apple's reviewer must be able to exercise Preview's
  core functionality — scan or enter a slug, see a previewed site — without signing in or
  providing credentials. Preview's whole flow (capability slug → `RemoteConfigSource` →
  render) is already account-free by construction; this decision is what pins that as a
  hard requirement going forward, not an accidental convenience.
- **4.2 (Minimum Functionality):** a bare WebView wrapper is exactly what 4.2 rejects as "not
  substantially different from a mobile website." This is the direct reason this stage
  (native Face ID/sign-in/scanner/camera/location/rating-prompt/Quick-Actions/analytics,
  real OS-level capabilities, not just chrome around a web page) exists *before* Mobilio
  Preview's submission, not after — Preview needs to demonstrate several of these working
  for whatever project is being previewed at review time, not ship as a thin wrapper and
  hope 4.2 doesn't apply.

This is also why `ConfigSource`'s `RemoteConfigSource` side (Фаза 1, schema/infra phase)
is being stubbed now, ahead of Mobilio Preview actually being built: Preview is the one
consumer that needs a config fetched live from a capability slug rather than bundled at
repack time, and getting the interface boundary right now means Preview's own build phase
only has to implement `RemoteConfigSource`, not redesign how the rest of the shell consumes
config.

**Why:** Submitting an app that structurally resembles a "generic content wrapper" without
addressing 4.7/1.2/4.2 head-on is a predictable, avoidable rejection — better to design for
these three guidelines from the start of this stage than to discover them during Mobilio
Preview's own review and lose a review cycle.

**Rejected:** Treating Mobilio Preview as a low-risk "just a WebView" submission and dealing
with 4.2/1.2/4.7 reactively if/when Apple rejects it — rejected; the whole point of
dogfooding Mobilio's own submission first (per [[2026-11-30-preview-right-after-shell-and-prod]])
is to find these problems before a client's app does, which only works if they're designed
for up front.

See [[STATUS]], [[2026-11-30-preview-right-after-shell-and-prod]],
[[2026-10-28-preview-proxy-capability-slug]], [[2026-11-30-shell-base-native-features-list]].
