import type { MemoryDto, MemoryFactDto } from "@/server/api/v1/_schemas/memory";
import type { MemoryContent } from "@/server/modules/memory/get-memory";
import type { UserFact } from "@/server/modules/memory/queries/user-facts";

export const toMemoryFactDto = (fact: UserFact): MemoryFactDto => ({
  id: fact.id,
  text: fact.text,
  kind: fact.kind,
  origin: fact.origin,
  sourceChat: fact.sourceChat,
  createdAt: fact.createdAt.toISOString(),
  updatedAt: fact.updatedAt.toISOString(),
});

export const toMemoryDto = ({
  isEnabled,
  items,
  limit,
}: MemoryContent): MemoryDto => ({
  isEnabled,
  items: items.map(toMemoryFactDto),
  limit,
});
