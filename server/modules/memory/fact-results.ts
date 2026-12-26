import type { UserFact } from "@/server/modules/memory/queries/user-facts";

/** Why a fact cannot be put into a memory. */
export type FactRefusal =
  | { status: "invalid_text" }
  | { status: "fact_exists" }
  | { status: "memory_full"; limit: number };

export type WrittenFact = { status: "ok"; fact: UserFact };
