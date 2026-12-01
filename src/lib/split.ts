/**
 * The amounts shown on the Post a Bill form, by Username (the Payer is always included).
 * Amounts the Payer edited stay as typed; the rest of the total is split equally in whole
 * pesos among the other ticked Members, and the remainder goes to the Payer unless the
 * Payer edited their own amount. Mirrors the default split in post_bill (Postgres).
 */
export function splitAmounts({ total, ticked, payer, edited }: {
  total: number;
  ticked: string[];
  payer: string;
  edited: Record<string, number>;
}): Record<string, number> {
  const names = ticked.includes(payer) ? ticked : [...ticked, payer];
  const out: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
  if (!Number.isInteger(total) || total <= 0) return out;

  const open = ticked.filter((n) => !(n in edited));
  const fixed = names.filter((n) => n in edited).reduce((sum, n) => sum + edited[n], 0);
  const remaining = Math.max(0, total - fixed);
  const base = open.length ? Math.floor(remaining / open.length) : 0;
  const remainder = open.length ? remaining - base * open.length : 0;

  for (const n of names) out[n] = n in edited ? edited[n] : open.includes(n) ? base : 0;
  if (!(payer in edited)) out[payer] += remainder;
  return out;
}
