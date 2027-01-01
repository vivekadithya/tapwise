# T27 handoff

- Route: GLM 5.4 through Claude Code. Session metadata reports `glm-5.4[1m]`; provider host `api.z.ai` (Z.ai). No nested delegation.
- Changed: `src/detect/engine/` (`geometry.mjs`, `locate.mjs`, `brands.mjs`, `categories.mjs`, `identify.mjs`, `decide.mjs`, `store.mjs`, `index.mjs`, `README.md`).
- `node --test tests/T27/*.test.mjs`: 21 passed, 0 failed. All positions in the tests are synthetic.
- `npm test`: 124 passed, 0 failed. `python3 plan.py`: 31 validated orders.
- Contract cases reproduced: a standalone outline containing the fix matches; two businesses 14 m apart produce a choice; 30 m against 90 m matches; a pharmacy inside a department store produces a choice, and the chosen sub-store uses the host merchant and an unconfirmed category; a same-brand sub-store is absorbed; a fuel desk stays Gas and separate; a remembered place within its radius matches with no lookup; a coarse fix never matches automatically.
- `locate` reads for a bounded time through an injected provider, keeps the most accurate fix and maps denied, unavailable and timeout to distinct errors. A transient error is survived; a denial is immediate unless a fix is already in hand.
- Brand sources checked 2026-12-31: Costco warehouse payment policy (Visa cards, Apple Pay accepted) from the Costco customer service answer linked in `brands.mjs`; Marriott Bonvoy brand list from `marriott.com/brands.mi`. Every other brand entry assigns a category from what the business is, not from issuer terms.
- Design choices worth review:
  - Parking is not a recognized type, because parking outlines surround stores and would otherwise "contain" a shopper walking to one.
  - Target and Walmart Supercenter carry an unconfirmed grocery category, because they may be rung up as grocery or general.
  - `decide` accepts a `coverage` radius. A reused or narrow lookup answer cannot vouch for what lies beyond it.
- One manual live check ran against the real service at public sample store positions. It is not part of any test. The pipeline matched a Walmart Neighborhood Market, matched Target with an unconfirmed category, folded a Costco pharmacy counter into the Costco warehouse outline, and asked when the only map data was a row of point-mapped restaurants.
- Not verified: real iPhone fixes, where indoor accuracy is worse than the synthetic 10–12 m used here. Thresholds may need tuning on device.
- Reviewer disposition: pending user review.
