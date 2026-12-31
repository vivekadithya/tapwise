# Optional Apple Pay transaction reminder

Set up this personal automation separately for each Wallet card you want to track. The action gives you a prompt to review the tap in TapWise. You choose the store and actual card and confirm the purchase. Physical card purchases use manual confirmation in TapWise.

1. On the iPhone, open **Shortcuts → Automation** and create a personal automation. If **Transaction** is available, choose it and select the Wallet card you want to track. Enable immediate execution if your iPhone offers that option.
2. Add **Show Notification** with the text “TapWise · Open purchase history to review your tap.” Keep this wording generic for the lock screen. You can use **Open URLs** with your own TapWise homepage as an optional manual handoff. Use the trusted origin where you installed TapWise and leave the URL free of purchase or account data.
3. After a tap, unlock the phone and open TapWise **Purchase history**. Select the shopper, saved store and actual card. Use **Save pending Apple Pay tap** if you want to verify details later, or **Confirm purchase** when you know the actual payment. Add an amount or reported rewards only when known. A saved pending item has no effect on rewards until you use **Confirm tap**.
4. If the same tap appears in history, use **Confirm tap** on that entry. Create a separate purchase for another transaction, even if the store, amount and card are identical. Review your issuer’s reported reward and billing-cycle count through the app’s correction controls as needed.

Verify one supported Apple Pay tap with the phone unlocked, repeat with the phone locked, and check that history remains unchanged before you confirm. Check that two actual purchases for the same amount create two entries and that confirming a pending tap only creates one confirmed entry. The Shortcut does not require card numbers, transaction IDs, amounts, merchant metadata, bank settings or balances from Wallet. Its behavior on an actual phone must be verified with the user’s device and iOS version.

[Apple transaction triggers](https://support.apple.com/guide/shortcuts/transaction-triggers-adp65c67538a/ios)
