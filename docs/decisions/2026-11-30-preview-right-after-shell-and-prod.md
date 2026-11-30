# Mobilio Preview moves right after shell polish + production infra — dogfood App Store review first

**Date:** 2026-11-30 — no implementing commit yet; this reorders the plan in [[STATUS]], it
doesn't change code.

**Decision:** Build and submit Mobilio Preview (on Mobilio's own Apple Developer account,
see [[2026-11-22-adhoc-mobilio-account-appstore-client-account]]) immediately after shell
polish and production infrastructure — not last, where it sat in the plan before this date.
While Apple reviews that submission, do Ad Hoc distribution and Paddle integration work in
parallel (both don't depend on the review's outcome). See [[STATUS]] for the actual dated
sequence this produces.

**Why:** Mobilio Preview is the company's *own* first App Store submission — doing it this
early is a deliberate dry run of Apple's review process (timeline, rejection reasons,
resubmission friction) on an app Mobilio fully controls, before any client's app ever goes
through the same review. Finding out how App Store review actually behaves for this specific
kind of app (a thin native shell around client sites) is lower-risk and more useful to learn
now than after committing to a client-facing timeline that assumes a smooth review.

**Rejected:** Keeping Mobilio Preview last (the original plan order) — rejected because it
would mean the very first time this team learns how Apple's review process treats this kind
of app is also the first time a *client's* app goes through it, with no prior dry run to
de-risk that.

See [[STATUS]], [[2026-11-22-adhoc-mobilio-account-appstore-client-account]].
