import { describeError } from "@/server/modules/memory/log-pass";
import {
  readSnapshot,
  type SnapshotKey,
  type SnapshotVersions,
  writeSnapshot,
} from "@/server/modules/memory/memory-snapshot";
import {
  type AnswerMemoryRow,
  listAnswerFacts,
  listAnswerMemories,
} from "@/server/modules/memory/queries/answer-memories";
import {
  type RenderedFacts,
  renderFacts,
} from "@/server/modules/memory/render-facts";

export type AnswerMemory = {
  account: RenderedFacts;
  /** Empty for a turn without a project of its own. */
  project: RenderedFacts;
  /**
   * The memory this chat is read into (the project's, else the account's) is
   * switched off: its facts are used, nothing new is saved from the chat.
   */
  isRememberingOff: boolean;
  isSnapshotReused: boolean;
};

const toVersion = (
  row: AnswerMemoryRow | undefined
): SnapshotVersions["account"] =>
  row
    ? {
        id: row.id,
        editedAt: row.editedAt?.toISOString() ?? null,
        isEnabled: row.isEnabled,
      }
    : null;

/**
 * A memory the user has not touched and left on. The first turns of a chat run
 * before its row exists, so its mere appearance is not a change.
 */
const isUntouched = (version: SnapshotVersions["account"]): boolean =>
  version?.editedAt === null && version.isEnabled;

const isSameVersion = (
  stored: SnapshotVersions["account"],
  current: SnapshotVersions["account"]
): boolean => {
  if (stored === null && isUntouched(current)) {
    return true;
  }
  return (
    stored?.id === current?.id &&
    stored?.editedAt === current?.editedAt &&
    stored?.isEnabled === current?.isEnabled
  );
};

const loadOrReuse = async (key: SnapshotKey): Promise<AnswerMemory> => {
  const [read, rows] = await Promise.all([
    readSnapshot(key),
    listAnswerMemories(key.userId, key.projectId),
  ]);
  const accountRow = rows.find((row) => row.projectId === null);
  const projectRow = rows.find((row) => row.projectId !== null);
  const versions: SnapshotVersions = {
    account: toVersion(accountRow),
    project: toVersion(projectRow),
  };
  // No row is a memory that is on.
  const chatRow = key.projectId ? projectRow : accountRow;
  const isRememberingOff = chatRow?.isEnabled === false;
  // A user's own add, edit, removal or switch shows at once. The background
  // pass changes none of what is compared: a running chat keeps what it has.
  const stored = read.isAvailable ? read.snapshot : null;
  if (
    stored &&
    isSameVersion(stored.versions.account, versions.account) &&
    isSameVersion(stored.versions.project, versions.project)
  ) {
    const { account, project } = stored;
    return { account, project, isRememberingOff, isSnapshotReused: true };
  }

  const facts =
    rows.length > 0
      ? await listAnswerFacts(
          key.userId,
          rows.map((row) => row.id)
        )
      : [];
  const render = (row: AnswerMemoryRow | undefined): RenderedFacts =>
    renderFacts(facts.filter((fact) => fact.memoryId === row?.id));
  const memory = {
    account: render(accountRow),
    project: render(projectRow),
  };
  if (read.isAvailable) {
    await writeSnapshot(key, { versions, ...memory });
  }

  return { ...memory, isRememberingOff, isSnapshotReused: false };
};

/**
 * The facts a text turn answers with. A memory switched off is still used: the
 * switch stops remembering only. `projectId` is the project the chat belongs
 * to (null for a project picked for one turn). Never rejects: null, a turn
 * without memory.
 */
export const loadAnswerMemory = async (
  key: SnapshotKey
): Promise<AnswerMemory | null> => {
  try {
    return await loadOrReuse(key);
  } catch (error) {
    console.warn("[memory] answer", {
      code: "load_failed",
      ...describeError(error),
    });
    return null;
  }
};
