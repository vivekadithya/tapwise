# TapWise arrival reminder

This is a personal iPhone Shortcut you assemble in Shortcuts. TapWise supplies the local JSON file. The same Shortcut can run when you enter a saved store or from Siri. Check the results on your iOS version before relying on the reminder.

1. In TapWise, choose the shopper and save your cards and branch. Open **Arrival alerts**, export the file and use **Save to Files**. Prefer a folder under **On My iPhone** so the file can work offline. Keep the exact name `tapwise-arrival.json`. Confirm replacement in TapWise after the file is in place. Note the store ID on the Arrival screen. Use the same file and branch ID each time.
2. In Shortcuts create a shortcut named **TapWise CVS** or use the name of your branch. Add **Get File from Folder**, select your folder and type `tapwise-arrival.json` for the file path. Turn off **Error If Not Found** if the action exposes it. Add **If** the file has no value, then **Show Notification** with “TapWise · Refresh the arrival file,” followed by **Stop This Shortcut**. End If. If your iOS version stops on a missing file, reopen TapWise to replace the file before testing again.
3. Add **Get Dictionary from Input** with the file as input. Get dictionary value for key `version`. If it is not the number `1`, show “TapWise · Export an updated arrival file” and stop. If malformed JSON stops the shortcut on your iOS version, replace the file from TapWise.
4. Get the `stores` value from the original dictionary. Get the value for your exact store ID from that dictionary. If missing, show “TapWise · Check the branch ID,” then stop. Use a branch-specific ID even if two branches share a label. Do not guess based on the merchant name.
5. Get the branch's `label`, `pick` and `base` dictionary values. Use **Current Date**. Check `pick` followed by `base`. For each, if it has a value, read `card`, `method`, `reason` and `validUntil`. Use **Get Dates from Input** on the ISO expiry. A usable entry has nonempty fields, a valid date strictly after Current Date, and method `applePay` or `physical`. If a candidate fails these checks, continue to the next.
6. For the first usable candidate, set payment text to “Apple Pay” for `applePay` or “Physical card” for `physical`. Use **Show Notification** with the branch label as title and “Use [card] · [payment text]. [reason]” as body. Immediately stop the shortcut so only one notification fires. If neither candidate qualifies, show “[label] · Open TapWise for a card pick.” This is also the generic message for a private snapshot.
7. Run the shortcut manually once. Grant access to the chosen Files folder when prompted. Try it after replacing the file. You can invoke the saved shortcut by name with Siri or assign it in **Settings → Action Button → Shortcut** on supported iPhones.
8. In **Shortcuts → Automation**, add an **Arrive** automation for the actual branch. Set the map boundary and choose **Run Immediately** where available. Add **Run Shortcut** and choose the branch shortcut. Walk outside the region before returning to test another arrival. Enable Location Services and Shortcuts notifications if needed. For neighboring locations, use the on-demand shortcut after choosing the branch.

| Test with the phone | Expected result |
|---|---|
| Current pick for the saved branch | One notification with card and payment method |
| Offer pick expires and base remains valid | One notification with the base card and payment method |
| Both entries are null or unusable | One generic reminder to open TapWise |
| Wrong store ID | Prompt to check the branch ID |
| File missing, malformed or version changed | Refresh prompt where the actions can recover, otherwise replace the file and rerun |
| Replacement during a locked-phone arrival | Manually verify new content on the device |
| Airplane Mode with the file on-device | Manually check the shortcut and a return visit |

[Apple arrival triggers](https://support.apple.com/guide/shortcuts/travel-triggers-apd8ebfc4e8e/ios) · [Apple personal automations](https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios)
