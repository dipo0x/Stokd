/** One line in the Activity feed. The API should return these; the screen only renders them. */
export type ActivityItem = {
  id: string;
  kind: 'filled' | 'boost' | 'deposit' | 'withdrawal' | 'refund' | 'seat' | 'sale';
  title: string;
  subtitle: string;
  /** Right-hand headline, already formatted, e.g. "+0.0548 NVDAc" or "+$10.00". */
  amount: string;
  /** Right-hand second line, e.g. "$10.00". */
  amountNote?: string;
  /** Signed dollars for money moves; in positive, out negative. */
  value?: number;
  /** Where it stands: done, still waiting, or undone (a refunded seat). */
  status: 'completed' | 'pending' | 'reversed';
  /** Pending items count under "Pending"; everything else is "Done". */
  pending?: boolean;
  /** ISO time, used to group into Today / Yesterday / Earlier. */
  at: string;
  /** Stock ticker and logo for stock and squad lines. */
  ticker?: string;
  icon?: string | null;
  /** Set on money in and out, for the network's logo. */
  network?: 'base' | 'base-sepolia';
};
