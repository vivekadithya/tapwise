# T28 handoff

- Route: GLM 5.4 through Claude Code. Session metadata reports `glm-5.4[1m]`; provider host `api.z.ai` (Z.ai). No nested delegation.
- Changed: `src/detect/osm/index.mjs`.
- `node --test tests/T28/*.test.mjs`: 10 passed, 0 failed. No test reaches the network; every response is a synthetic fixture.
- `npm test`: 124 passed, 0 failed. `python3 plan.py`: 31 validated orders.
- One POST goes to `https://overpass-api.de/api/interpreter`. The body holds only the query: a position rounded to five decimals and a radius of 200–300 m. Coordinates never appear in a URL.
- The query asks for shops, dining, fuel, pharmacies, lodging, transit, EV charging and listed leisure types. The type lists come from the engine, so the query and the recognizer cannot drift.
- Responses are parsed into raw places with a point and closed outlines. Split outline pieces are joined, courtyards are excluded, and closed, removed, untagged or misplaced elements are dropped.
- Failures are typed: `invalid`, `offline`, `busy`, `paused`, `unavailable`, `aborted`, `timeout`, `malformed`, `too-large`. Response size and element count are capped.
- Answers are kept in memory for one minute, at most eight of them, and a request follows the previous one by at least five seconds. A reused answer reports half the coverage of a fresh one.
- Consent, connectivity and the shopper-facing messages are decided outside this module, as the work order requires.
- Planning probes, not tests, found two service facts. The main instance answers 406 to a generic client name but serves browsers and named clients. Browser requests are allowed by the service's CORS headers.
- Reviewer disposition: pending user review.

## Overture Bay Area release handoff

- Route: primary Codex session, direct implementation and review. Public Places extract, version 2026-12-16.0, is generated into on-demand tiles by the Pages workflow; the service worker does not precache the tiles. Map credits and licenses accompany the build.
- Evidence: `npm test`: 182 passed; `npm run test:browser`: all 20 phone-width browser modules passed; `python3 plan.py`: 35 validated orders. Static build and Rakuten publication guard passed. The built-app synthetic outside-region test passed for OpenStreetMap fallback. A local built-app browser test with real public index data and simulated GPS near Deccan Morsels displayed it first among nearby choices and showed a card after selection.
- Limits: points data is a fixed dated snapshot, not real-time; GPS and nearby businesses can make a choice necessary. No locked-phone arrival or physical-device verification. The rectangle covers the Bay Area and adjacent areas, not all of California. Fallback occurs on missing coverage, unavailable tiles, or no supported places; a missing business among other supported results may still be missed.
