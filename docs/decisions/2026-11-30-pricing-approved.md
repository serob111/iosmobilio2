# Pricing approved — monthly + annual tiers, Test on iPhone credited, turnkey publish fee

**Date:** 2026-11-30 — no implementing commit yet (Paddle integration/pricing page update
haven't landed); this is the owner's approval of the figures, not a code change.

**Decision:** Approved, replacing [[2026-11-22-pricing-below-median-proposed]]'s proposed
(not-yet-approved) numbers:

- **Test on iPhone** — $29 one-time. Credited as a discount on the customer's first plan
  invoice if they go on to subscribe (not an independent, non-refundable fee stacked on top).
- **Starter** — $29/mo or $199/yr.
- **Pro** — $69/mo or $590/yr.
- **Agency** — $199/mo or $1990/yr.
- **Turnkey App Store publication** (на client's own Apple Developer account, see
  [[2026-11-22-adhoc-mobilio-account-appstore-client-account]]) — $299.

For Paddle ([[2026-11-22-payment-paddle-merchant-of-record]]): two separate prices per plan
(monthly and annual), not a single price with a computed discount — Paddle needs each as its
own sellable price object. The $29 Test-on-iPhone credit is applied as a discount on the
first invoice, not a separate Paddle product refunded/cancelled later.

**Why:** Owner-approved figures, replacing the earlier "below median" proposal's first-
year-discount structure (Starter $199 first/$149 after; Pro $849 first/$590 after; Agency
$1990/yr only, no monthly option) with flat monthly+annual tiers across the board, plus a
new one-time turnkey-publish fee that didn't exist in the original proposal.

**Rejected:** [[2026-11-22-pricing-below-median-proposed]]'s first-year-discount model —
superseded, not combined with these figures.

See [[STATUS]], [[2026-11-22-payment-paddle-merchant-of-record]], [[2026-11-22-pricing-below-median-proposed]].
