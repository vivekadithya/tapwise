# TapWise handoff for Claude Code

Work in `/home/agentadmin/projects/tapwise` on Firebat. Read [AGENTS.md](AGENTS.md), [CONTRACT.md](CONTRACT.md), and [TASKS.md](TASKS.md). The user wants a personal iPhone checkout assistant that takes a single card setup, identifies the store when opened, shows a clear card recommendation, and surfaces an in-store cashback offer only when the available data supports a match. Target $0 incremental cost with a $3 ceiling. Paid tools and services require explicit approval. Copilot and Scavio are outside the plan.

## Start here

1. Run `git status --short`, inspect the working tree and preserve the existing changes. The latest observed commit was `eafbb38`. The mobile redesign and Rakuten work are present as local changes. A fresh clone will miss them. Do not reset or overwrite the Firebat checkout.
2. Verify Claude Code resolves to GLM 5.4 before using `claude --model sonnet`. Check provider and model without printing credentials. Report the verified model in each result. The latest implementation pass used verified GPT-6.1 Terra workers at the user’s request. The original task routes remain recorded in TASKS.md.
3. Run `python3 plan.py` and `python3 plan.py T32 T33`. Review prerequisite evidence in `tests/T*/RESULT.md`. Structural validation establishes independence. It does not accept a task.
4. Use the table below to resume. A working local prototype does not establish provider enrollment, hosted behavior, or physical iPhone acceptance. Use at most two workers with one owner per write scope and the Firebat tracker as described in AGENTS.md.

| Task | What remains | Status |
|---|---|---|
| [T32](TASKS.md#t32-publish-and-verify-the-checkout-offer-snapshot-path) | Verify snapshot delivery on the iPhone build with synthetic offers and document the live source gate | Local synthetic delivery, test isolation and narrow-screen layout verified. Hosted verification and live source approval remain open. |
| [T33](TASKS.md#t33-prototype-private-read-only-transaction-sync) | Prototype read-only transaction sync with synthetic data or a provider sandbox | Local synthetic sync and private snapshot export implemented. A Plaid Sandbox adapter passed mocked tests. Real Sandbox testing, bank enrollment and institution-specific access remain open. |
| [T34](TASKS.md#t34-track-monthly-points-and-bonus-progress) | Show estimated monthly earnings and welcome bonus progress. Confirm rewards only when supported by issuer or program evidence. | Monthly screen implemented under More with local import, base estimates and optional bonus evidence. Automated issuer reconciliation remains open. |
| [T35](TASKS.md#t35-verify-the-travel-bonus-source-and-alert-gates) | Verify a permitted free transfer bonus source and exercise the alert flow | Optional AwardClaw import implemented. The live check returned an empty list. The source does not establish card eligibility. Phone scheduling remains open. |
| [T25](TASKS.md#t25-personal-release-and-regression-audit) | Integrate and verify the release, including iPhone, offline and update behavior | New monthly route is wired into the web entry point. Physical and hosted checks remain open. |

## Keep what already works

- The mobile wallet is a one-time catalog picker. The app shows the best supported card and payment method using local IndexedDB and the existing reward engine. Offers, purchase history, travel goals, transfer partners, manual bonus import and backups already exist.
- The PWA automatically looks up likely stores while open after consent. It asks when the location is ambiguous and supports manual and offline fallbacks. It cannot read merchants from the terminal, select Apple Pay cards or run reliable background GPS checks. Avoid reimplementing foreground detection. Revisit a native prototype only if the user makes it a separate priority, and verify it on their Mac and iPhone.
- Firebat's `agentadmin` cron entry runs at 03:17 host time. It invokes `tools/rakuten_refresh.py`, which starts a new anonymous Playwright session through `tools/rakuten-page.mjs`. The job updates `test-results/rakuten-site/rakuten-offers.json` locally. The last verified manual run loaded 80 public offers by scoping **See More** to the offer grid. The next scheduled run had not been verified when the job was installed. Check the log before assuming cron is working. Avoid starting a duplicate job.
- The local public-page experiment was explicitly requested after discussing Rakuten's terms. Those terms restrict automation and indexing. Keep it separate from any public rollout. Never sign into Rakuten, reuse session cookies, read rewards balances, automate activation, or count public leads as guaranteed rewards. T32 should use synthetic data for hosting verification until an authorized live source is available.
- GitHub Pages is configured for `tapwise.vivekadithya.com`. The local redesign and Rakuten index were not deployed. Verify actual HTTPS and bundled behavior during T25. Keep bank data, real household profiles, secrets and application tokens out of Pages, source control, logs and prompts. Do not publish the working tree as a side effect of a test.
- The Amex email example only announced that the statement was ready. It had no reward totals or attachment. Plaid's documented statement product was for depository accounts, and SimpleFIN's standard transaction data did not establish PDF or rewards coverage. Recheck provider facts before selecting one. No recurring PDF uploads, paid dependencies or bank sign-ins are needed for fixture-based work.

## Evidence and verification

See the task result files for the latest tests. The pagination follow-up previously loaded 80 offers in a live anonymous session. The Terra follow-up added fixture-only validation and did not run the Rakuten scanner against the live directory. Run the task's focused suite, `npm test` and `python3 plan.py` after implementation. Run `npm run test:browser` and `npm run build` for browser or integration changes. Exercise the built app and inspect iPhone-width renders. Keep sandbox and physical-device limitations explicit. A simulated location, fixture feed or successful HTTP response cannot stand in for a real iPhone arrival test.

Use the existing Playwright runtime on Firebat when available. Existing browser tests use synthetic data and block outside requests. See [T12](tests/T12/RESULT.md), [T21](tests/T21/RESULT.md), [T25](tests/T25/RESULT.md) and [T31](tests/T31/RESULT.md) for prior evidence and open checks.
