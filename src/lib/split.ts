/** Equal split in whole pesos; the remainder goes to the Payer (same rule as post_bill in Postgres). */
export function equalSplit(total: number, usernames: string[], payer: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (usernames.length === 0 || !Number.isInteger(total) || total <= 0) {
    for (const u of usernames) out[u] = 0;
    return out;
  }
  const base = Math.floor(total / usernames.length);
  const remainder = total - base * usernames.length;
  for (const u of usernames) out[u] = base + (u === payer ? remainder : 0);
  return out;
}

/** Move whatever is unassigned (total minus the sum) onto one Member's amount. Returns a new map. */
export function assignLeftover(total: number, amounts: Record<string, number>, to: string): Record<string, number> {
  const sum = Object.values(amounts).reduce((a, b) => a + b, 0);
  return { ...amounts, [to]: Math.max(0, (amounts[to] ?? 0) + (total - sum)) };
}
