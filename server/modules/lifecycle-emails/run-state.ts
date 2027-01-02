import type { EmailKind, EmailSend } from "@/server/db/schema";

export type RunState = {
  startedAt: Date;
  /** No more calls to Resend in this run. */
  isStopped: boolean;
  /** Resend has accepted a letter in this run, so our account works. */
  hasSent: boolean;
  /** Refused as letters, in a row: ours to judge by what comes next. */
  suspects: EmailSend[];
  /** Calls with no answer or a 5xx, in a row. */
  outageFailures: number;
  sent: Partial<Record<EmailKind, number>>;
  failedCount: number;
  /** A letter 2-4, which shows prices, was due. */
  hasPriceLetter: boolean;
  /** One letter per account per run. */
  handled: Set<string>;
  isAppPageShown: boolean;
};

export const createRunState = (
  startedAt: Date,
  isAppPageShown: boolean
): RunState => ({
  startedAt,
  isStopped: false,
  hasSent: false,
  suspects: [],
  outageFailures: 0,
  sent: {},
  failedCount: 0,
  hasPriceLetter: false,
  handled: new Set(),
  isAppPageShown,
});
