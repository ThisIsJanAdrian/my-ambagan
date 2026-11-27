# Bills take effect when posted; mistakes are fixed by Voiding

An earlier design held every regular Member's Bill as Pending until the Creator or a Moderator approved or rejected it, with auto-approval for the Creator and Moderators, and edit and withdraw for the Payer while Pending (ticket #010). We dropped the approval step. A Bill now creates its Shares the moment it is posted, whoever the Payer is.

The approval step put a gate on the common case. Every Bill waited on one or two specific people, and a Room whose Creator was away could not record anything. The trust it bought was thin: Shares appear on each debtor's feed in plain sight, so a bogus Bill is visible at once and can be removed.

The safeguard is Void instead of approval. The Payer, the Creator or a Moderator can Void a Bill while none of its Shares are Settled, which cancels its unsettled Shares (Marked paid ones included) and keeps the Bill in history as Voided. Once a Share is Settled, money has been confirmed as changing hands, so the Bill can no longer be undone. Posted Bills are never edited: to fix a mistake, Void and repost. This keeps the Audit log and every debtor's view straightforward, with no state where an amount changes under someone's feet.

We accepted that a Member can post a Bill that debtors did not agree to, and that a debtor sees it before anyone has reviewed it. The remedy is for the Payer, the Creator or a Moderator to Void it. Whether a debtor should be able to dispute a Share is left for later.
