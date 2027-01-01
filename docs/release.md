# Personal release checkpoint

[Run and install TapWise](first-visit.md). The built web app runs locally, including card recommendations, offer records, purchase history, travel goals, transfer comparisons and manual bonus import. The tools reuse the existing browser and local storage. No hosting or paid data subscription is required to run the local build, and none was provisioned.

For backups, open **Local data** and export a JSON file for the active shopper. The data stays on your device unless you deliberately share the file. You can preview and restore a backup under its original shopper ID. The per-shopper erase uses a separate confirmation. Remove any exports and Shortcut files independently if you need to remove every copy. For a reset or rollback, keep a verified backup and redeploy your previous static build on the same origin. Reopen the previous build after the service worker update finishes, then compare the saved profile and checkout with the backup. This release uses version 1 data.

## Remaining device and source checks

- Install on a physical iPhone, run the first-visit walk test and verify notification permissions, locked-phone arrival, file replacement and Offline Files behavior.
- Test the optional Wallet trigger on that iPhone if using it. The manual recording path is available today.
- Before enabling scheduled travel monitoring, verify a permitted public JSON feed, publish the non-personal data on an authorized reachable HTTPS origin, and verify a locked-phone Shortcut run and deduplication.

Browser evidence covers offline relaunch, interrupted cache installation and recovery, checkout, arrival export, offers, history, travel inputs, manual bonus deduplication and backup restore. Device and live-source validation are separate release checks.

## Private rewards prototype

In **More → Monthly rewards**, TapWise opens a [private transaction snapshot](transaction-sync.md) and estimates [monthly earnings and bonus progress](monthly-rewards.md). The app reads the file locally. A synthetic data path is available. The current implementation does not have an authorized connection to a real bank or a verified way to ingest issuer statements automatically.

[Checkout offer snapshot verification](rakuten-release.md) uses fixtures in the Pages build. Firebat holds its experimental live snapshot separately. [Transfer bonus source notes](../jobs/bonuses/README.md) describe the optional local AwardClaw check and why program-level leads need issuer confirmation. No paid service or background notification job was added for this release candidate.
