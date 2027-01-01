# T33 handoff

Implementation: Codex session (actual provider/model metadata not exposed to this worker); requested GLM route not verified or used. Files: `src/transaction-sync/`, `jobs/transactions/demo.mjs`, `docs/transaction-sync.md`, and `tests/T33/`. Synthetic local adapter only; no real connection or bank coverage verified.

`node --test tests/T33/*.test.mjs`: pass (1 test file; two test cases). Covers all-page commit and outage retry, duplicates, corrections, removals, refunds, shopper separation, ambiguous and resolved mapping, reconnect status, malformed input and private path restriction. No browser/device check required for this local CLI prototype. Full suite and browser tests deferred to coordinator because T32 has an external-access risk.

Reviewer disposition: pending coordinator review. Live enrollment remains blocked on explicit user authorization, provider/institution coverage, a secure private backend and a complete sandbox-tested adapter.

Review follow-up: snapshot validator now rejects extra fields, overlong merchant text and more than 10,000 transactions. The synthetic CLI accepts explicit shopper/card/date values and exclusively creates a 0600 snapshot outside the repository. `node --test tests/T33/*.test.mjs tests/T35/*.test.mjs` passed (2 files, 7 test cases), including a CLI export/permissions/no-overwrite check. Follow-up implementation: Terra (verified by coordinator). Reviewer disposition remains pending.

Sandbox adapter follow-up: `src/transaction-sync/plaid-sandbox.mjs` uses an injected transport and fixed Sandbox URL, maps Plaid-shaped pages with strict signed-cent conversion, and handles account-less removals within the scoped connection. No network requests or real credentials were used. `node --test tests/T33/*.test.mjs` passed (2 files, 7 cases). Plaid Sandbox remains unverified live; enrollment, reconnect flow and Production access remain unimplemented. Reviewer disposition remains pending.
