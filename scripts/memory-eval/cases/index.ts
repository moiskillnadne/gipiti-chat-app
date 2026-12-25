import type { EvalCase } from "../types";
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
