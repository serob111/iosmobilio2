# Waitlist API handoff

No waitlist endpoint exists in the current API. The web form calls the proposed
endpoint below; MSW and the production screenshot script supply fake responses only
in tests. Product code never reports success without a successful HTTP response.
Until the API is deployed, a submission displays the localized retryable error.

## Request

`POST /waitlist`, public, JSON, no session cookie required. Allow the configured web
origin through CORS. Enforce content type, body size and origin policy for public forms.

```json
{"email":"person@example.com","locale":"en","interests":["android","smartPush"]}
```

- email: required, trimmed, normalized case-insensitively, valid email, max 254 chars.
- locale: en or ru.
- interests: optional array (default []), unique values, maximum 10 entries:
  android, tv, previewApp, accountFreeTest, smartPush, deviceTools, analytics,
  ratingAndQuickActions, monetization, plans.

## Response and persistence

- 202 `{ "accepted": true }` for both new and existing emails; do not disclose membership.
- Unique normalized-email database constraint; atomic upsert to avoid concurrent duplicates.
  Merge selected interests on repeated submissions; preserve prior selections when omitted.
- 400 standard VALIDATION_ERROR for invalid input; 429 RATE_LIMITED with Retry-After.
- Rate limit server-side by IP (suggested 5 requests / 10 minutes) and normalized email
  (suggested 3 / day), using Redis and hashed keys. Do not log raw emails.
- Store normalized email, locale, interest IDs, created/updated timestamps and consent
  source/version. Use only for requested launch announcements; implement unsubscribe
  before sending any announcements. No emails are sent by this web change.

The UI validates email, supports empty interests, pending/success/error states, and
localizes 400/429/network/unavailable outcomes. Backend validation, deduplication and
rate limiting are the main session's work; none are claimed as implemented here.
