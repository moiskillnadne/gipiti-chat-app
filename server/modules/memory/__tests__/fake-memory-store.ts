/** In-memory stand-ins for Redis and the answer queries. */
import type { AnswerMemoryRow } from "@/server/modules/memory/queries/answer-memories";

export type FakeFact = { memoryId: string; kind: string; text: string };

export const createFakeStore = () => {
  const values = new Map<string, unknown>();
  const rows: (AnswerMemoryRow & { userId: string })[] = [];
  const facts: FakeFact[] = [];

  return {
    values,
    rows,
    facts,
    redis: {
      getex: (key: string): Promise<unknown> =>
        Promise.resolve(values.get(key) ?? null),
      set: (key: string, value: unknown): Promise<string> => {
        values.set(key, structuredClone(value));
        return Promise.resolve("OK");
      },
    },
    listRows: (
      userId: string,
      projectId: string | null
    ): Promise<AnswerMemoryRow[]> =>
      Promise.resolve(
        rows.filter(
          (row) =>
            row.userId === userId &&
            (row.projectId === null || row.projectId === projectId)
        )
      ),
    listFacts: (_userId: string, memoryIds: string[]): Promise<FakeFact[]> =>
      Promise.resolve(
        facts.filter((fact) => memoryIds.includes(fact.memoryId))
      ),
    addMemory: (
      id: string,
      projectId: string | null,
      editedAt: Date | null = null,
      isEnabled = true
    ): void => {
      rows.push({ id, projectId, editedAt, isEnabled, userId: "user-1" });
    },
    addFact: (memoryId: string, text: string): void => {
      facts.push({ memoryId, kind: "fact", text });
    },
    clear: (): void => {
      values.clear();
      rows.length = 0;
      facts.length = 0;
    },
  };
};
