# TapWise

**Implementation contract · v1**  
A personal iPhone assistant that answers “Which card should I use here?” before checkout and helps the household turn rewards into a specific trip.

Implementation is underway under `/home/agentadmin/projects/tapwise`. See [local development setup](tools/README.md) to run the checks. The budget assumes $0 in new spending. The user's $3 ceiling limits project spending.

| Accepted task | What works |
|---|---|
| [T01 · Foundation](tests/T01/RESULT.md) | Shared validators, synthetic fixtures, browser runner and static build |
| [T02 · Card catalog](tests/T02/RESULT.md) | Sourced earning rules for five card products |
| [T03 · Local storage](tests/T03/RESULT.md) | Shopper isolation, revision checks, backups and restore |
| [T05 · Offer evaluation](tests/T05/RESULT.md) | Eligibility, activation checks and exact comparison of compatible offer sets |
| [T06 · Card calculator](tests/T06/RESULT.md) | Exact ranking, payment method, spending threshold fallback and alternatives |
| [T07 · Saved stores](tests/T07/RESULT.md) | Branch editing, text and category search, and optional nearby lookup |
| [T09 · Checkout screen](tests/T09/RESULT.md) | Calculator-driven checkout screen with a CVS demo and tested amount threshold |

See the [card picker](artifacts/wallet.png), [dining recommendation](artifacts/dining.png), [hotel recommendation](artifacts/hotel.png) and [travel goals](artifacts/Travel.png) from the built app with a synthetic wallet. [Run or install TapWise](docs/first-visit.md) using the static build. [Personal release notes](docs/release.md) describe the desktop evidence and open device checks.

| Workflow | Status |
|---|---|
| [First store visit](docs/first-visit.md) | Card setup, saved stores, checkout, and arrival-file export passed in Chromium, including offline reload. Physical iPhone arrival and file replacement remain open. |
| [Offers and history](docs/offers.md) | Public search, local imports, manual Rakuten confirmation, purchase records and redemptions pass. The optional Wallet trigger needs an iPhone. |
| [Monthly rewards](docs/monthly-rewards.md) | Open **More → Monthly rewards** for a synthetic demo or local transaction import. Estimates and user-reported credits are separate. Live bank sync is unavailable. |
| [Travel](docs/trips.md) | Partner directory, wishlist, one-account quotes and manual bonus deduplication pass. An optional local AwardClaw check provides public leads. Scheduled alerts need card eligibility evidence and physical iPhone verification. |
| [Personal release](tests/T25/RESULT.md) | Static build and local backup, restore, erase and offline update tests pass. No production hosting was provisioned. |

## Start an implementation session

1. Read [the product and interface contract](CONTRACT.md) and [agent rules](AGENTS.md).
2. Run `python3 plan.py` here to validate the graph and see possible parallel work. Open [the work orders](TASKS.md) for the full details.
3. Run `python3 plan.py T01` for the first agent's brief. For two agents, check a pair with `python3 plan.py T02 T03`. The command prints instructions only. Confirm prerequisites against accepted handoffs before dispatch.
4. After every task, run its own checks and the project checks, review actual changes, then record the result. A valid plan alone says nothing about the implementation passing.

## Delivery order

| Checkpoint | What the household can try | Required tasks |
|---|---|---|
| First store visit | Pick cards, save CVS, see one offline recommendation, get a repeatable iPhone arrival reminder | T01–T12 |
| Offers and purchase tracking | Discover offers, import terms, confirm eligibility, record actual card use and review missed rewards | T13–T17 |
| Trip planning | Look up partners, match a resort, price the gap, watch for bonuses and use a trip to break close ties | T18–T24 |
| Personal release | Verify on real devices, recover from stale data and prove the $0 workflow | T25 |

T12, T17 and T24 integrate their respective features. T25 joins and verifies them. Independent work may start as soon as dependencies pass. Prioritize the first-store checkpoint when capacity is limited. T01 establishes common interfaces. Later agents can test against synthetic examples before the adjacent feature is finished.

## Suggested two-worker queue

Each row is a valid dispatch after prior rows pass. Pull a ready task forward if a worker is waiting. For instance, while a phone test is pending, the offer and travel modules can still proceed. GLM 5.4 handles bounded implementation tasks. Terra handles specified workflows, integration and verification. Each Sol assignment carries a rationale tied to a particular correctness risk in TASKS.md.

| First worker | Second worker |
|---|---|
| T01 · Terra · contracts and runner | — |
| T05 · Sol · eligibility | T02 · GLM · card rules |
| T06 · Sol · ranking | T07 · GLM · branch search |
| T10 · Terra · snapshot | T04 · GLM · wallet |
| T03 · Terra · storage | T09 · GLM · checkout |
| T08 · Terra · shell | T11 · GLM · Shortcuts |
| T12 · Terra · first visit | T13 · GLM · offer search |
| T15 · Terra · private import | T14 · GLM · offers UI |
| T16 · Sol · history | T18 · GLM · partner list |
| T21 · Terra · source refresh | T23 · GLM · wishlist UI |
| T20 · Sol · transfer math | T19 · Terra · resort matching |
| T22 · Terra · alerts | T17 · Terra · rewards integration |
| T24 · Terra · travel integration | — |
| T25 · Terra · combined release | — |
