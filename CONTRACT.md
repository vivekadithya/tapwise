# TapWise v1 · product and interface contract

## What a successful visit looks like

Set up once per shopper. Select a card product, indicate whether it is in Apple Wallet or physically carried, and save a specific store. On every distinct arrival at that address, show one available card, how to pay and a short reason. Always remind, including for the default or with no default configured. Show a named fallback if a choice depends on a minimum purchase. At an unfamiliar location, run “Which card?” from Siri, the Home Screen or a supported Action Button, then pick the store or category. Never require an amount to give a base pick.

A saved location belongs to a branch. An address alone cannot distinguish a CVS inside Target from a standalone CVS. Ask when ambiguous, allow correction, and keep an explicit store override separate from the inferred category. Location detection is best effort. Automatic coverage requires a personal Arrive automation per saved location. The payment terminal provides no usable pre-tap merchant feed to this design. The shopper chooses the card in Wallet or takes out a physical card. A configured Wallet transaction trigger can help record a tap afterwards. A physical purchase requires confirmation.

## Decisions and constraints

- U.S. consumer cards, USD, one active shopper per installation. Local household profiles are independent. Only explicitly available and authorized cards participate. A spouse's account can appear as a separate trip funding option. No implicit combining of balances. For two devices use explicit imports with separate shopper selection. No live household sync in v1.
- Start with Amex EveryDay, Wells Fargo Autograph Visa, Marriott Bonvoy Boundless, Costco Anywhere Visa by Citi and Chase Sapphire Preferred. Confirm the exact product at setup. No sensitive card numbers needed. Point valuations are editable preferences. Include a per-program value, a supported effective date and a plain explanation of each recommendation.
- Static installable web app using HTML, CSS, browser ES modules with JSDoc, IndexedDB, manifest and service worker. Node 22 for tools, built-in test runner, Playwright for browser checks. Use the existing environment where available and pin only needed dev dependencies. Build to a static folder hosted on an existing trusted HTTPS origin. Use a local development server for desktop tests. No public deployment by default. Private user data stays out of the deployed files.
- Keep the calculator and saved choices usable offline. Use no metered APIs, paid hosting, native signing subscription, GPU or AI inference dependency. Offer lookup and bonus monitoring are optional network features. Use only documented or permitted data access. A static site cannot protect embedded secrets. Default to local import. Never proxy bank credentials. No purchase, enrollment, transfer or booking is executed by TapWise.
- Default to concise lock-screen wording. Opt into showing card names during setup. The private alternative says “Card pick ready for CVS” and provides an on-demand lookup. No location history collection. Request location only for a user-initiated nearby search. A denied permission always leaves text/category search available.

## Shared data and seams

T01 formalizes these names in `src/contracts/` with JSDoc, runtime boundary checks and small synthetic examples. IDs are stable opaque strings. All exported data uses version 1. Use UTC instants and an explicit IANA timezone for date-only offer deadlines, normalized to an exclusive end. No hidden clock or network calls inside pure calculations. Unknown values are explicit nulls.

| Record | Required meaning |
|---|---|
| Profile / Card | shopperId, cardId, productId, ownership or authorization, enabled, methods [applePay, physical], optional manually marked default, per-currency valuation in integer millionths of a dollar per point, dated cycle counters and remaining caps |
| Rule | product, category or merchant scope, reward currency, rational earn rate, spending cap and reset, bonus condition, excluded channels, effective interval, source URL and checked date |
| Store / Visit | storeId, merchantId, branch label, category, confidence, accepted methods and networks or unknown, channel, shopperId, optional eligible subtotal in integer cents, now, timezone. Keep address and coordinates local |
| Offer | id, source, source offer ID, shopper and eligible card IDs, merchant and channel, method, activation and linked-card states, start/end, threshold, fixed cents or basis points or extra points, maximum benefit left, remaining uses, exclusions, stack restrictions, evidence and freshness |
| Pick | storeId, cardId, method, short reason, itemized rewards in native units and estimated cents, conditions, alternatives, uncertainty flags, quote time and validUntil. A no-match result has a reason and recovery action |
| Purchase | id, shopper, branch, amount if known, recommended and actual card and method, occurredAt, confirmation, refund link, observed rewards if confirmed. A notification is never a purchase |
| Partner / Bonus | source program, eligible product, destination, directed integer ratio, increment, limits, estimated delay, effective interval, eligibility and registration conditions, bonus rate, source URL, checkedAt |
| Goal / Quote | resort ID, program, dates, guests, room, award and cash quotes with taxes and fees, owner-specific balances, timestamps, remaining gap, transfer steps and savings, verification flags |

Modules export the following entry points. The coordinator passes the same repositories, clock and fixture-compatible adapters to each screen. T01 supplies the shared test harness. Later features register via explicit composition at integration time.

| Owner | Interface |
|---|---|
| T02, T03 | `catalog(asOf)`, `openStore()` with read, atomic change, backup, restore, erase and revision |
| T05–T07 | `evaluateOffers(visit, card, method, offers)`, `rank(visit, state)`, `resolveStore(query, branches)` |
| T04, T08, T09, T14, T16, T23 | `mount(root, services)` returns dispose. Host injects navigation, repository, calculators and adapters. Render untrusted text as text |
| T10, T11 | `makeSnapshot(state, now)` and a documented iOS Shortcut consuming its JSON using a saved storeId |
| T13, T15 | `discover(merchant, signal)`, `importPersonal(input, shopperId)` return normalized candidates and source status |
| T16 | `recordPurchase(event, state)` returns a deduplicated change set, applied atomically |
| T18–T22 | `partners(program, product, asOf)`, `matchProperty(input, directory)`, `quoteTransfer(goal, route, bonus, now)`, `readBonuses(source, signal)`, `evaluateAlerts(goals, feed, history, now)` |

### Checkout engine interfaces

- `catalog(asOf)` accepts a UTC instant and returns `{products, rules}`, with active versioned rules. Products carry `{productId, label, network, currency, transferEligible}`. Use `membership-rewards`, `wells-fargo-rewards`, `bonvoy`, `cashback-cents` and `ultimate-rewards`. Base spend earns one rule's rate per dollar. `cashback-cents` is cents earned per dollar and each earned cent is worth 10,000 millionths of a dollar. A base rule has `scope:{category:"general"}`. Additional rules may constrain `category`, `merchantId`, or both. Use `{groupId, limitCents}` for a shared spend cap. Subtotal above the remaining cap falls back to the most specific eligible uncapped rule. A missing counter or cap balance never unlocks a higher rate. An incremental cycle bonus is `condition:{type:"cyclePurchaseCount", minimum:20, multiplier:{numerator:6,denominator:5}}`, separate from the base rate selection. This applies to eligible base earnings when the current purchase makes the confirmed count reach the minimum. Estimates never assert posting dates.
- `rank(visit, state)` receives `{store, profile, rules, offers, products, tripPreference, nearTieCents}`. The ranker accepts a versioned Visit and passes `{...visit, merchantId:store.merchantId}` to `evaluateOffers`. It merges confirmed profile and card valuations into the evaluated card and retains separate confirmed and conditional amounts. Profile values fill missing currency values. Card-level values override them.
- Ranking returns the versioned Pick with `estimatedCents`, `perDollar` and reward entries `{currency, units:{numerator, denominator}, offerId}` where a null offerId identifies base earnings. Alternatives use the same card ID, method, reward summary and estimated cents. Unknown spend shows the value per $1. A supported trip preference is `{verified:true, shopperId, currency, validUntil}`. It applies only to a matching eligible shopper and base program before expiry. Missing preferences act as neutral. Default `nearTieCents` to zero. For no eligible result, use null card, method and estimated cents and include a recovery action.
- Store methods use `applePay` and `physical`. Card networks and store network lists use lowercase network IDs such as `visa` and `amex`. Cap balances use `{groupId, remainingCents, confirmed, start, end}` and billing cycle counts use `{type:"cyclePurchaseCount", count, confirmed, start, end}`. Only verified intervals containing the visit time apply. A future or stale interval cannot make an earning tier certain. Treat `excludedMerchantIds` on a rule as a list of merchant IDs that disqualify that rule. The ordinary base rule remains available when a category condition fails.
- `evaluateOffers(visit, card, method, offers)` returns `{items, conditional, excluded}`. An item has `{offerId, currency, units:{numerator, denominator}, validUntil, perDollar}`. Use `cashback-cents` for fixed and percentage cash benefits. For a fixed points award supply `evidence.currency`. Conditional and excluded entries have `{offerId, reason}`. Keep fractions exact during evaluation. For unknown spend, return per-dollar items only for percentage offers with zero minimum and no cap. Put fixed, capped or minimum-spend offers in conditional. Cap limits expressed in cents apply to cash benefits. Unclear cap units or calculation terms are conditional.
- Confirmed offers require a matching shopper, eligible card, exact merchant, eligible channel/method, activation `confirmed`, a valid time interval and evidence `{validUntil, exclusionsCleared}`. Rakuten additionally requires a confirmed linked card. Wallet-tracking uncertainty remains conditional unless the evidence explicitly confirms `walletTrackingConfirmed:true`. Producers mark public leads with `evidence.kind:"public"`. Treat an unknown minimum or remaining use count as conditional. Dates are start-inclusive and end-exclusive. Treat `"any"` as an explicit universal offer channel. An excluded offer may remain visible for explanation.
- Deduplicate by `(source, sourceOfferId)`. Equivalent duplicates collapse. Conflicting terms for the same key require confirmation. Stack two confirmed offers only when both explicitly list the other's `"allow:<source>:<sourceOfferId>"` in `stackRestrictions`. An `"exclusive"` restriction overrides allow. Maximize eligible combined value without duplicate benefits. Unverified combinations stay out of the confirmed total. Tie-break by stable offer IDs.

## Decision rules and reference cases

1. Filter by shopper, availability, card network, method and merchant. Unknown acceptance is a caveat. Reject known conflicts. If no usable card exists give a useful action. Compare feasible card and payment-method pairs. Rank certain value first. Break exact ties by an eligible active trip preference, then Apple Pay preference, then stable product and card IDs. A near-tie tolerance in cents is explicit opt-in, initially zero. Show any tradeoff. No unverified travel route can win a tie.
2. Estimate rewards using integer or rational math. Multiply points by the user's valuation, add applicable cashback and confirmed compatible offers, then round once for display. Compare exact values before rounding. Respect issuer-specific rounding rules where documented. Compare per-dollar rates if the amount is unknown. Show fixed or minimum-spend promotions as conditional then. Use eligible spend after discounts. Never suggest extra spending to unlock an offer.
3. Public offer leads, unknown stackability, uncertain activation, stale snapshots, uncertain exclusions and online-only promotions at checkout contribute zero to the confirmed total. Count each reward only once. Display any conditional upside separately. A verified eligible physical Rakuten purchase may beat Apple Pay. Keep uncertain wallet tracking out of the guaranteed comparison. Show required actions, program, source and expiry.
4. Synthetic CVS case, $50 eligible spend, Amex 1× at 1.8¢ versus Marriott 2× at 0.7¢ yields $0.90 versus $0.70. Verified compatible Amex $5 off $50 and physical-only 5% linked cashback give $8.40 total on physical. At $49.99 the $5 disappears. Test the 19th versus 20th qualifying Amex purchase, cycle reset, cap crossing, expiry, refund, spouse-only card and conflicting offers. Unconfirmed counters never confer bonuses.
5. For a trip calculate the shortfall after existing usable points. Apply the verified base ratio, promotional rules, posting order and rounding to whole allowed transfer increments. Choose the smallest transfer that closes the gap within limits. Synthetic 60,000-point gap, 4 to 3 ratio, 1,000-point steps, 25% bonus yields 64,000 versus 80,000 without it. Check one step less. A zero gap needs zero transfer. If the balance is too low report the deficit. Never infer current award availability or personalized eligibility from a public announcement.

## iPhone bridge and monitoring

The installed PWA and Shortcuts cannot assume shared browser storage. Export a minimal per-shopper file through the user-operated Files flow. On changes, flag the old export and guide replacement. iOS cannot detect unexported changes. Use a short expiry, at most 24 hours by default for offer picks, bounded by the next rule or offer cutoff. Include a separately computed, longer-lived base pick, also bounded by its own expiry. On stale or malformed data show a safe base pick if independently valid, otherwise offer manual lookup. Store a local file reference, never an account token. Provide an on-demand copy of the same shortcut. Verify replacement behavior on a real phone.

```json
{
  "version": 1, "revision": 7, "generatedAt": "2026-12-01T08:00:00Z",
  "stores": {
    "demo-cvs": {
      "label": "CVS",
      "pick": {"card": "Example A", "method": "physical", "reason": "Linked offer", "validUntil": "2026-12-02T08:00:00Z"},
      "base": {"card": "Example B", "method": "applePay", "reason": "Best travel value", "validUntil": "2026-12-08T08:00:00Z"}
    }
  }
}
```

Pick and base may independently be null. Private snapshots omit card detail and carry a generic reminder only. Do not include GPS, account IDs, balances, offer payloads or trip data. The installed app must show the export age and what needs refreshing.

A separate daily personal Shortcut can consume a minimal watch list of program pairs, a public normalized feed and a device-local ledger of seen promotions. A free, scheduled Firebat job may prepare that feed if a permitted source and existing reachable HTTPS host are available. Publish only non-personal facts and provenance. Validate reachability from the phone. Without an accessible source, use a manual import or foreground refresh, label coverage and never claim background monitoring is active. Recheck in the app before suggesting a transfer. Require exact room, party and dates, fresh availability, eligibility, required registration, posting time and a value comparison against cash. Require user action at the issuer. A bonus alone is a prompt to investigate.

## References to recheck during implementation

- [Apple arrival triggers](https://support.apple.com/guide/shortcuts/travel-triggers-apd8ebfc4e8e/ios), [transaction triggers](https://support.apple.com/guide/shortcuts/transaction-triggers-apd65c67538a/ios), [Wallet access](https://developer.apple.com/documentation/passkit/pkpasslibrary/passes%28%29).
- [Offer.love public and personal API](https://offer.love/api-docs/), [privacy](https://offer.love/privacy/), [Rakuten in-store](https://www.rakuten.com/in-store), [mobile wallet tracking](https://www.rakuten.com/blog/answers-to-15-common-questions-about-rakuten/).
- [Chase Sapphire Preferred transfer terms](https://www.chase.com/sapphire-cards/personal/preferred), [Amex transfers](https://www.americanexpress.com/us/customer-service/faq.transfer-membership-reward-points.html), [Hyatt awards](https://world.hyatt.com/content/gp/en/rewards/free-nights-upgrades.html), [partner discovery](https://frequentmiler.com/transfer-partner-master-list/), [bonus discovery](https://www.point.me/insights/current-transfer-bonuses/). Review issuer terms before promoting any discovered rate to verified status.
