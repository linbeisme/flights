# PointsBoard v11.4.7 Release Notes

Release date: 2026-08-16

## Highlights

- Enlarged the SerpApi usage badge and added quota status bands: healthy through 75%, warning above 75% through 95%, critical above 95% but below 100%, and dark-red exhausted state at 100% or more.
- At 100% monthly SerpApi usage, PointsBoard visibly suspends Cash Fare search until the next renewal cycle while award-space search remains available. Backend quota guards from v11.4.6 remain authoritative.
- Enlarged points-required and Realized CPP values in recommendation and result views.
- Added Aircraft and Fare Class display when Seats.aero trip segment data supplies `AircraftName`/`AircraftCode` and `FareClass`. Missing metadata is not fabricated and is hidden in compact route displays.
- Aircraft/Fare Class metadata also flows into exact-same-flight and round-trip leg displays.
- Preserves all v11.4.6 SerpApi consumption controls, selected-cabin-only cash pricing, and the round-trip provider request cap.

## Cloudflare / secrets

No new Cloudflare secret is required. Existing `SERPAPI_KEY` and `SEATS_AERO_API_KEY` settings continue to be used. Do not set `SERPAPI_QUOTA_GUARD=off` unless intentionally disabling the server-side quota guard.
