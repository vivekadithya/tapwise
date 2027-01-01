# T31 handoff

- Implemented by a Codex worker with GPT-6.2 Sol. Model substitution from the work order's GLM route was made by the coordinator.
- Offers lists saved merchant names first, shows the reviewed brand directory, and preselects a recognized merchant detected at checkout. Merchant IDs are shared with checkout and purchase history. Unrecognized merchants require saving a branch, and older offers remain editable if their branch was removed.
- `node --test tests/T31/*.test.mjs` passed both cases. The T14 and T31 browser fixtures passed at 375 px in Chromium with external requests blocked. The T31 fixture detected a merchant at checkout, followed the real Offers route, saved an offer before its branch was saved, calculated the additional cash back, and displayed the separate redemption confirmation in history.
- `python3 plan.py` validated 31 work orders. The aggregate Node check passed 30 of 31 test files at this checkpoint. T26's contract check was reported to the coordinator for reconciliation with work in progress.
- Reviewer disposition pending. Physical iPhone testing is outside this fixture.
