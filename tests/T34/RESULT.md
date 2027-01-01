# T34 handoff

- Implementation: Codex delegated worker (actual provider/model metadata not independently exposed); coordinator review pending. Files: `src/monthly-rewards/index.mjs`, `docs/monthly-rewards.md`, `tests/T34/`.
- `node --test tests/T34/*.test.mjs`: passed (1 test file, 4 cases). `python3 plan.py`: 35 orders validated. The 375px browser fixture passed with synthetic data and external requests blocked; it checks a loaded estimate, wrong-shopper rejection and stale report clearing. A synthetic screenshot was captured and visually inspected at `/tmp/tapwise-monthly-synthetic.png`; it is a fixture without the full shell styling.
- T33 browser-safe `validateSnapshot` is used. Only uncapped unconditional general rates are estimated on posted date. Refunds and cross-month welcome progress are supported, with programs kept separate. Unknown categories/caps/cycle terms and unverified postings are explicitly stated. The welcome credit field is user-reported and applies to the selected card and exact period.
- Snapshot paste and file import are limited to 2 MB, local and ephemeral. Invalid imports clear the prior result. Late file reads cannot replace a later import. No provider or external service used.
- Full-suite run during T32 found T26 failing (33 of 34 test files passed); coordinator informed. T34 requires coordinator integration and combined regression run. Monthly user-reported credit amount input and demo button were not added; no confirmed monthly rewards are inferred. Device testing remains pending.

## Follow-up: monthly reported credit and demo

- Added an optional user-reported monthly credit entry with explicit program, positive whole points or cash cents, posting date and short issuer source. It displays separately from estimates, identifies the posting month and states that TapWise has not verified it. The entry remains on screen only.
- Added a one-click synthetic $100 demo using a configured card and selected month; the result is visibly synthetic and optional personal credit fields are cleared.
- `node --test tests/T34/*.test.mjs`: passed (1 test file, 5 cases). Targeted 375px browser fixture passed with external requests blocked; it exercises both the reported credit and the demo. Coordinator review and integration remain pending.

- Built-app review follow-up: synthetic demo uses today's date for the current month, otherwise the month's final date, so current catalog rules are included where available. Regression checks cover December 30 and leap-year February; the T34 unit suite and 375px browser fixture pass. The estimate now appears immediately after the month selector, before optional welcome settings. Months with no active catalog rate still show the transaction as unavailable.

- Visual polish follow-up: month, one-click demo and local file import are first; paste and welcome inputs are disclosures, Calculate remains visible, and results precede optional settings. Scoped dark/mint styles added. Inspected synthetic 375px screenshot at `/tmp/tapwise-monthly-synthetic.png`. T34 unit suite and the T34 and T32 browser fixtures passed with external requests blocked.
