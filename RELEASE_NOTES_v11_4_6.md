# PointsBoard v11.4.6 Release Notes

Release date: 2026-08-15

## SerpApi quota protection
- Added `/api/serpapi-usage`, backed by SerpApi's Account API.
- The frontend displays current monthly usage, monthly allowance, searches remaining, and renewal date when available.
- Warning begins at 80% of the plan allowance (200 searches on a 250-search plan).
- Cash-fare requests fail closed when quota cannot be verified, unless `SERPAPI_QUOTA_GUARD=off` is explicitly configured.
- Cash-fare requests are blocked before provider search calls when the reported remaining balance is insufficient.
- Booking-option SerpApi calls use the same quota guard.
- Account API responses are normalized server-side so API keys, email addresses, and account metadata are not exposed to the browser.

## Search-limit conservation
- One-way reward searches request cash fares only for cabins selected in the reward filters and only where award availability exists.
- Multi-route one-way reward searches run cash-bearing bundles sequentially so later routes see refreshed quota state.
- Round-trip reward searches now keep multi-cabin selections intact.
- Round-trip cash searches run only for selected cabins that have award availability in both directions for the same date pair.
- Round-trip cash tasks are sequential to reduce quota races.
- Round-trip Google Flights follow-up requests are capped at two departure-token follow-ups, for a maximum of three SerpApi provider requests per cabin/date pair.
- Flexible round-trip cash searches no longer blindly price date/cabin combinations without qualifying award availability.

## CPP behavior
- Each award cabin is matched against cash pricing for the same cabin before CPP is calculated.
- Existing live-only provenance and exact/schedule/carrier/benchmark matching remain unchanged.

## Compatibility
- Saved-route `cashCabin` is retained for backward compatibility and Cash Fares tab prefilling, but reward-search CPP now follows the active reward-cabin filters.
- Existing v11.4.5 functionality and regression coverage are retained.

## Validation
- Full `npm test` suite passes, including new v11.4.6 quota, security, request-cap, and selected-cabin tests.
- A production Vite build could not be executed in the analysis environment because dependency installation was unavailable; deployment CI remains configured to run clean install, tests, build, and Wrangler dry-run.
