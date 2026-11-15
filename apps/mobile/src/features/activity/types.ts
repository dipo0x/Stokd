/** One line in the Activity feed. The API should return these; the screen only renders them. */
export type ActivityItem = {
  id: string;
  kind: 'filled' | 'boost' | 'deposit' | 'refund';
  title: string;
  subtitle: string;
  /** Right-hand headline, already formatted, e.g. "+0.0548 NVDAc" or "+$10.00". */
  amount: string;
  /** Right-hand second line, e.g. "$10.00". */
  amountNote?: string;
  /** Pending items count under "Pending"; everything else is "Done". */
  pending?: boolean;
  /** ISO time, used to group into Today / Yesterday / Earlier. */
  at: string;
};
