import type { ProjectDto } from "@/server/api/v1/_schemas/project";
import { joinInstructions } from "@/server/modules/projects/instructions";

type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  swatch: string | null;
  contextEntries: string[];
  isDefault: boolean;
  pinned: boolean;
  usageCount: number;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  chatCount: number;
  fileCount: number;
  lastChatAt: Date | null;
};

/** Leaves out the owner, which a client already knows. */
export const toProjectDto = (row: ProjectRow): ProjectDto => ({
  id: row.id,
  name: row.name,
  description: row.description,
  swatch: row.swatch,
  contextEntries: row.contextEntries,
  isDefault: row.isDefault,
  pinned: row.pinned,
  usageCount: row.usageCount,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  instructions: joinInstructions(row.contextEntries),
  isArchived: row.archivedAt !== null,
  chatCount: row.chatCount,
  fileCount: row.fileCount,
  lastActivityAt: (row.lastChatAt ?? row.updatedAt).toISOString(),
});
