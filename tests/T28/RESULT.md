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
