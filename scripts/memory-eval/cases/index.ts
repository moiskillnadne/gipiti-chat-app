import type { EvalCase } from "../types";
import { ACCOUNT_LONG_CASES } from "./account-long";
import { ACCOUNT_NOTHING_CASES } from "./account-nothing";
import { ACCOUNT_SAVING_CASES } from "./account-saving";
import { BLOG_CASES } from "./blog";
import { CHANGE_CASES } from "./changes";
import { CODE_CASES } from "./code";
import { CONTRACT_CASES } from "./contracts";
import { MEMORY_RULE_CASES } from "./memory-rules";

import { RENOVATION_CASES } from "./renovation";
import { SAFETY_CASES } from "./safety";
import { SMALL_TALK_CASES } from "./small-talk";
import { STUDY_CASES } from "./study";

export const EVAL_CASES: readonly EvalCase[] = [
  ...STUDY_CASES,
  ...CONTRACT_CASES,
  ...BLOG_CASES,
  ...RENOVATION_CASES,
  ...CODE_CASES,
  ...SMALL_TALK_CASES,
  ...CHANGE_CASES,
  ...SAFETY_CASES,
  ...MEMORY_RULE_CASES,
];

export const ACCOUNT_CASES: readonly EvalCase[] = [
  ...ACCOUNT_SAVING_CASES,
  ...ACCOUNT_NOTHING_CASES,
  ...ACCOUNT_LONG_CASES,
];

export const EVAL_SETS = {
  project: EVAL_CASES,
  account: ACCOUNT_CASES,
} satisfies Record<string, readonly EvalCase[]>;

export type EvalScope = keyof typeof EVAL_SETS;
