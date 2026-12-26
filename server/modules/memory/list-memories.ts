import {
  listMemorySummaries,
  type MemorySummaryRow,
} from "@/server/modules/memory/queries/list-memory-summaries";

export type Memories = {
  account: { isEnabled: boolean; factCount: number };
  projects: { projectId: string; isEnabled: boolean; factCount: number }[];
};

export const toMemories = (rows: readonly MemorySummaryRow[]): Memories => {
  const memories: Memories = {
    account: { isEnabled: true, factCount: 0 },
    projects: [],
  };
  for (const { projectId, isEnabled, factCount } of rows) {
    if (projectId === null) {
      memories.account = { isEnabled, factCount };
    } else {
      memories.projects.push({ projectId, isEnabled, factCount });
    }
  }
  return memories;
};

export const listMemories = async (userId: string): Promise<Memories> =>
  toMemories(await listMemorySummaries(userId));
