# T31 handoff

- Implemented by a Codex worker with GPT-6.2 Sol. Model substitution from the work order's GLM route was made by the coordinator.
- Offers lists saved merchant names first, shows the reviewed brand directory, and preselects a recognized merchant detected at checkout. Merchant IDs are shared with checkout and purchase history. Unrecognized merchants require saving a branch, and older offers remain editable if their branch was removed.
- `node --test tests/T31/*.test.mjs` passed both cases. The T14 and T31 browser fixtures passed at 375 px in Chromium with external requests blocked. The T31 fixture detected a merchant at checkout, followed the real Offers route, saved an offer before its branch was saved, calculated the additional cash back, and displayed the separate redemption confirmation in history.
- `python3 plan.py` validated 31 work orders. The aggregate Node check passed 30 of 31 test files at this checkpoint. T26's contract check was reported to the coordinator for reconciliation with work in progress.
- Reviewer disposition pending. Physical iPhone testing is outside this fixture.

## Public Rakuten matches at checkout

OpenAI Codex implemented the unauthenticated public-page reader in tools/rakuten_refresh.py, a fresh-snapshot merchant match in src/checkout/rakuten.mjs, and an activation link in checkout that appears only for a positive match. Public offers do not affect the ranker. The service worker skips caching this feed. The current public HTML returned 21 recognized tiles. The first browser experiment could not load a second batch, so the scanner indexes only the initial HTML and marks coverage partial. It never sends login information or cookies. Browser fixtures use synthetic cards and offers.

All 148 Node tests and 17 Chromium fixtures passed. The plan and static build passed. The Firebat cron job targets test-results/rakuten-site/rakuten-offers.json. GitHub Pages deployment and the first scheduled run are unverified.

Pagination follow-up. The public page renders three See More buttons after loading. Scoping to the control immediately after the offer grid increased the count from 21 to 42. The revised clean browser scan followed the remaining batches and indexed 80 offers in one run. Coverage remains marked partial and the scheduled refresh uses the existing Firebat browser runtime. No iPhone deployment.
