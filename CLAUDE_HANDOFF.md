# TapWise handoff for Claude Code

## Product goal

TapWise is a personal iPhone assistant that helps Vivek choose the best eligible card at a store and plan points transfers for travel. Keep the service at $0 if possible; the absolute spending ceiling is $3. Do not enroll in the Apple Developer Program or use paid APIs without explicit approval.

The current web app is a useful rewards-logic prototype, but its manual saved-branch flow is not the desired experience. The user does not want to save or select a store on each visit.

## Desired experience

- One-time setup: enter the cards the shopper has, point values if desired, and grant location permission.
- On opening the app near a store, automatically use location to identify the likely merchant/branch and show the best card, payment method, estimated rewards, and concise rationale. Ask for confirmation only when nearby places are ambiguous.
- If feasible, a native iOS prototype should test automatic arrival notifications while the app is closed. Treat iOS location delivery as best effort and manage the 20-region monitoring limit. Do not claim that the payment terminal or Apple Pay exposes merchant identity before payment.
- The user manually selects the recommended card in Apple Pay or uses a physical card. TapWise must not claim to know Apple Pay's default card or change it.

## Cost and distribution decision

Use Xcode's free Personal Team for an installable native prototype on the user's own iPhone. Apple expires free provisioning after 7 days, so the user must periodically rebuild/reinstall. Do not pay $99/year for this project. The permanent hosted PWA remains available without iOS signing, but it cannot perform reliable background GPS/geofence checks on iPhone. Web Push could display server-sent messages but cannot itself discover that the user arrived at a store.

The user has a Mac with Xcode. Firebat is Linux. Native build/sign/install and physical location tests must happen on the user's Mac/iPhone; do not claim Firebat can produce or install an iOS build. Use a native shell only if it materially enables the desired experience. Keep existing JavaScript reward logic reusable or port it with parity tests.

## Current project state

- Project: `/home/agentadmin/projects/tapwise`
- Git remote: `https://github.com/vivekadithya/tapwise.git`, branch `main`.
- Static app has card rules, ranking, offers, local purchase history, transfer partners, resort goals, manual bonus import, backup/restore, and an installable PWA shell. It stores shopper data in browser-local IndexedDB.
- Current web UI requires selecting a saved branch; it does not automatically resolve current GPS to a nearby business and does not perform background location monitoring.
- Existing code, architecture, tests, and earlier task contracts describe the web build. Read `CONTRACT.md`, `AGENTS.md`, `TASKS.md`, and `docs/first-visit.md` before changing the architecture. Do not treat their manual-store flow as accepted product UX; update those contracts and tests for the revised experience.
- A GitHub Pages workflow exists at `.github/workflows/pages.yml`. GitHub Pages is enabled for `tapwise.vivekadithya.com`. Squarespace DNS CNAME `tapwise` -> `vivekadithya.github.io` was observed resolving to GitHub Pages. At last check, the HTTP page returned 200, but HTTPS certificate was not yet issued; verify before telling the user the iPhone install is ready.
- Initial repo commit: `10902d1`. Pages workflow commit: `edd5ed1`. The first Pages Actions deployment succeeded.
- Verification already run after adding the workflow: `npm test` passed 25/25 test files; `npm run build` succeeded. Browser and phone checks do not establish automatic location behavior.

## Privacy and card facts

- Never commit real card numbers, account identifiers, bank credentials, exact location histories, balances, or screenshots of financial accounts.
- Keep all household card ownership and reward profile details out of this public handoff. The user can enter their cards privately in the app during personal setup.
- No automatic issuer login, Apple Pay wallet read, payment terminal NFC merchant read, offer activation, points transfer, or booking exists.
- If nearby-store search uses a third-party data service, disclose that coordinates are shared before implementing it; prefer a no-cost source and provide a manual fallback. Do not add paid API calls.

## Recommended next work

1. Review this handoff and the current contracts. Propose the smallest native iOS prototype that removes per-visit store selection.
2. Implement foreground automatic nearby-place detection first. Use Apple's native location/MapKit facilities where possible; localize permission requests and keep an explicit ambiguity fallback.
3. Add native arrival monitoring only after the foreground flow works. Automatically manage a small set of monitored candidate locations; explain the iOS limit and do not promise every-store coverage.
4. Keep the existing hosted PWA as a fallback and rewards-logic reference. Do not remove it or break its Pages deployment.
5. Add tests for ranking parity and location-to-merchant resolution. Build and test on the Mac with Xcode, then verify foreground detection and a real background-arrival notification on the user's iPhone. Clearly label simulator-only evidence.

## Continue in Claude Code

From the Firebat checkout, start Claude Code in the project directory:

```bash
cd /home/agentadmin/projects/tapwise
claude
```

The GitHub remote is already configured locally. Check `git status` before editing. Use the configured GLM model only if Claude Code's active provider/model confirms GLM 5.4; do not infer the model from the CLI name. Keep personal data out of prompts and repository files.
