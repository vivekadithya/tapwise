# T26 handoff

- Route: GLM 5.4 through Claude Code. Session metadata reports the model as `glm-5.4[1m]`; the provider host is `api.z.ai` (Z.ai), checked from settings without printing credentials. No nested delegation.
- This session revised the shared contract under the user's direct instruction. That work normally belongs to the coordinator.
- Changed: `CONTRACT.md`, `TASKS.md`, `tests/T26/`.
- `node --test tests/T26/*.test.mjs`: 6 passed, 0 failed. The test pins the revised visit, the lookup disclosure, the ordered sources, the ban on storing a fix, the detection records and interfaces, and the new work orders.
- `npm test`: 93 passed, 0 failed. `python3 plan.py`: 31 validated orders.
- The visit now reads location on opening, identifies the store and asks only when nearby places are ambiguous. The saved-store flow stays as the manual fallback.
- The single lookup provider is the OpenStreetMap Overpass API at `overpass-api.de`. Coordinates are rounded to about one meter, with a radius of at most 300 m.
- One feasibility probe ran during planning and is not part of any test. Nominatim's nearest-feature lookup returned a waste basket for a sample position, so enumeration uses the Overpass API instead. Overpass allows browser requests and answered in about 0.7 s with a 3 KB result.
- Left unchanged: the constraint still says "No public deployment by default", although a personal GitHub Pages deployment exists. That is a product decision for the user.
- Reviewer disposition: pending user review.
