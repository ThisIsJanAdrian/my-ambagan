/** Messages on Home, the Bill screen and Post a Bill. Edit the wording here. */
export const HOME = {
  // Home
  updating: "Loading…",
  updatedNow: "Updated just now",
  updatedAgo: (minutes: number) => `Updated ${minutes} min ago`,
  allSquare: "You are all square.",
  nothingToDo: "Nothing needs your action right now.",
  totalsNote: "Totals add up what each person owes you and what you owe each person, before netting.",
  lastRejected: "Your last payment was rejected",
  paymentGone: "That payment is no longer waiting for your confirmation. The list has been refreshed.",
  markedPaid: "Marked paid",
  confirmed: "Payment confirmed",
  rejected: "Payment rejected",
  billVoided: "Bill voided",
  rejectTitle: "Reject this payment?",
  rejectBodyHome: (debtor: string, amount: string, title: string) => `${debtor}’s payment of ${amount} for ${title} goes back to Unpaid. They can mark it paid again.`,

  // Bill screen
  cannotVoid: "This Bill can no longer be voided: one of its Shares is already Settled, or you no longer have permission.",
  shareNotUnpaid: (debtor: string) => `${debtor}'s Share is no longer Unpaid. The Bill has been refreshed.`,
  paymentNotWaiting: (debtor: string) => `${debtor}'s payment is no longer waiting for your confirmation. The Bill has been refreshed.`,
  shareSettled: (debtor: string) => `${debtor}'s Share marked settled`,
  rejectBodyBill: (debtor: string, amount: string, title: string) => `${debtor}'s payment of ${amount} for “${title}” goes back to Unpaid. They can mark it paid again.`,
  settleTitle: (debtor: string) => `Mark ${debtor}'s Share settled?`,
  settleBody: (amount: string, debtor: string, title: string) => `You are confirming you received ${amount} from ${debtor} for “${title}”. It is recorded in the Audit log, cannot be undone, and this Bill can no longer be voided.`,
  voidTitle: "Void this Bill?",
  voidBody: (title: string) => `“${title}” and every unsettled Share on it are cancelled for everyone. It stays visible as Voided and this is recorded in the Audit log.`,

  // Post a Bill
  wholePesos: "Amounts are whole pesos: digits only.",
  totalInvalid: "Enter the total as a positive whole number of pesos: digits only, no commas or decimals.",
  needOtherMember: "Tick at least one other Member to split with.",
  zeroAmounts: (names: string) => `No amount yet for ${names}. Untick them or give them an amount.`,
};
