import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat, project } from "@/server/db/schema";
import {
  seedChat,
  seedMessage,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { listChats } from "@/server/modules/chat/list-chats";
import { moveChat } from "@/server/modules/chat/move-chat";
import { buildProjectChatPageQuery } from "@/server/modules/chat/queries/list-project-chats-page";
import { getProject } from "@/server/modules/projects/get-project";
import { listProjectChats } from "@/server/modules/projects/list-project-chats";
import { listProjects } from "@/server/modules/projects/list-projects";
import { getProjectsByUserId } from "@/server/modules/projects/queries/get-projects-by-user-id";
import { updateProjectForUser } from "@/server/modules/projects/update-project-for-user";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import {
  deleteUsers,
  seedProject,
  seedProjectFile,
  seedUser,
} from "./seed-project-data";

const createdUserIds: string[] = [];

const seedTestUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

/** A chat of a project, last active at `lastMessageAt` (database text). */
const seedProjectChat = async ({
  userId,
  projectId,
  lastMessageAt,
  title,
}: {
  userId: string;
  projectId: string;
  lastMessageAt: string | null;
  title?: string;
}): Promise<string> => {
  const chatId = await seedChat({
    userId,
    createdAt: "2026-03-01 10:00:00",
    title,
  });
  await db.execute(
    sql`UPDATE "Chat" SET "project_id" = ${projectId}::uuid,
        "last_message_at" = ${lastMessageAt}::timestamp
        WHERE "id" = ${chatId}::uuid`
  );

  return chatId;
};

const readActivity = async (
  chatId: string
): Promise<{ projectId: string | null; lastMessageAt: string | null }> => {
  const [row] = await db
    .select({
      projectId: chat.projectId,
      lastMessageAt: sql<string | null>`${chat.lastMessageAt}::text`,
    })
    .from(chat)
    .where(eq(chat.id, chatId));

  return row;
};

/** Walks every page, two chats at a time, and returns the ids in order. */
const readAllPages = async (
  userId: string,
  projectId: string
): Promise<string[]> => {
  const ids: string[] = [];
  let after: { createdAt: string; id: string } | null = null;

  for (let page = 0; page < 20; page++) {
    const result = await listProjectChats({
      userId,
      projectId,
      limit: 2,
      after,
    });
    if (result.status !== "ok") {
      throw new Error(result.status);
    }
    ids.push(...result.chats.map(({ id }) => id));
    const last = result.chats.at(-1);
    if (!(result.hasMore && last)) {
      return ids;
    }
    after = { createdAt: last.positionText, id: last.id };
  }

  throw new Error("The pages do not end.");
};

const archive = async (userId: string, projectId: string): Promise<void> => {
  await updateProjectForUser({
    userId,
    projectId,
    changes: { isArchived: true },
  });
};

const sortedDescending = (ids: string[]): string[] => [...ids].sort().reverse();

describe("projects and their chats against a real database", () => {
  beforeEach(() => {
    createdUserIds.length = 0;
  });

  afterEach(async () => {
    await deleteUsers(createdUserIds);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  describe("the chats of a project", () => {
    it("pages equal times, microseconds and missing times without loss", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const seed = (lastMessageAt: string | null): Promise<string> =>
        seedProjectChat({ userId, projectId, lastMessageAt });
      const without = [await seed(null), await seed(null), await seed(null)];
      const newest = await seed("2026-03-05 10:00:00.000002");
      const next = await seed("2026-03-05 10:00:00.000001");
      const equal = [
        await seed("2026-03-04 10:00:00"),
        await seed("2026-03-04 10:00:00"),
        await seed("2026-03-04 10:00:00"),
      ];
      await seedChat({ userId, createdAt: "2026-03-09 10:00:00" });

      // Act
      const ids = await readAllPages(userId, projectId);

      // Assert
      expect(ids).toEqual([
        ...sortedDescending(without),
        newest,
        next,
        ...sortedDescending(equal),
      ]);
    });

    it("lists an archived project and hides another user's", async () => {
      // Arrange
      const userId = await seedTestUser();
      const otherUserId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedProjectChat({
        userId,
        projectId,
        lastMessageAt: "2026-03-04 10:00:00",
      });
      await archive(userId, projectId);

      // Act and assert
      expect(await readAllPages(userId, projectId)).toEqual([chatId]);
      expect(
        await listProjectChats({
          userId: otherUserId,
          projectId,
          limit: 20,
          after: null,
        })
      ).toEqual({ status: "project_not_found" });
    });

    it("is read through chat_project_last_message_idx", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      await seedProjectChat({
        userId,
        projectId,
        lastMessageAt: "2026-03-04 10:00:00",
      });
      // Most of the user's chats are outside the project.
      await db.execute(
        sql`INSERT INTO "Chat" ("id", "createdAt", "title", "userId")
            SELECT gen_random_uuid(), now(), 'Other', ${userId}::uuid
            FROM generate_series(1, 500)`
      );
      await db.execute(sql`ANALYZE "Chat"`);
      const { sql: queryText, params } = buildProjectChatPageQuery({
        userId,
        projectId,
        limit: 20,
        after: {
          createdAt: "2026-03-05 00:00:00.000001",
          id: randomUUID(),
        },
      }).toSQL();

      // Act
      const plan = await db.$client.begin(async (transaction) => {
        await transaction.unsafe("SET LOCAL enable_seqscan = off");
        const rows = await transaction.unsafe(
          `EXPLAIN ${queryText}`,
          params as string[]
        );

        return rows.map((row) => String(row["QUERY PLAN"])).join("\n");
      });

      // Assert
      expect(plan).toContain("chat_project_last_message_idx");
      expect(plan).not.toContain("Sort");
    });
  });

  describe("moving a chat", () => {
    it("takes the newest message time, and clears both with null", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedChat({
        userId,
        createdAt: "2026-03-01 10:00:00",
      });
      await seedMessage({ chatId, createdAt: "2026-03-03 10:00:00.000005" });
      await seedMessage({ chatId, createdAt: "2026-03-02 10:00:00" });

      // Act and assert
      const moved = await moveChat({ userId, chatId, projectId });
      expect(moved).toMatchObject({ status: "ok", chat: { projectId } });
      expect(await readActivity(chatId)).toEqual({
        projectId,
        lastMessageAt: "2026-03-03 10:00:00.000005",
      });

      await moveChat({ userId, chatId, projectId: null });
      expect(await readActivity(chatId)).toEqual({
        projectId: null,
        lastMessageAt: null,
      });
    });

    it("takes the creation time of a chat with no message", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedChat({
        userId,
        createdAt: "2026-03-01 10:00:00",
      });

      // Act
      await moveChat({ userId, chatId, projectId });

      // Assert
      expect((await readActivity(chatId)).lastMessageAt).toBe(
        "2026-03-01 10:00:00"
      );
    });

    it("changes nothing for the project it is in, archived or not", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedProjectChat({
        userId,
        projectId,
        lastMessageAt: "2026-03-04 10:00:00",
      });
      await seedMessage({ chatId, createdAt: "2026-03-09 10:00:00" });
      await archive(userId, projectId);

      // Act
      const result = await moveChat({ userId, chatId, projectId });

      // Assert
      expect(result.status).toBe("ok");
      expect((await readActivity(chatId)).lastMessageAt).toBe(
        "2026-03-04 10:00:00"
      );
    });

    it("reads an upper-case project id as the project it is in", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedProjectChat({
        userId,
        projectId,
        lastMessageAt: "2026-03-04 10:00:00",
      });
      await archive(userId, projectId);

      // Act
      const result = await moveChat({
        userId,
        chatId,
        projectId: projectId.toUpperCase(),
      });

      // Assert
      expect(result).toMatchObject({ status: "ok", chat: { projectId } });
    });

    it("waits for a message being saved and counts it", async () => {
      // Arrange: a message insert that has not committed.
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedChat({
        userId,
        createdAt: "2026-03-01 10:00:00",
      });
      let moving: ReturnType<typeof moveChat> | undefined;

      // Act
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO "Message_v2" ("id", "chatId", "role", "parts", "attachments", "createdAt")
              VALUES (${randomUUID()}::uuid, ${chatId}::uuid, 'user', '[]'::json, '[]'::json, '2026-03-05 10:00:00'::timestamp)`
        );
        moving = moveChat({ userId, chatId, projectId });
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
      await moving;

      // Assert
      expect((await readActivity(chatId)).lastMessageAt).toBe(
        "2026-03-05 10:00:00"
      );
    });

    it("refuses an archived project", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedChat({
        userId,
        createdAt: "2026-03-01 10:00:00",
      });
      await archive(userId, projectId);

      // Act
      const result = await moveChat({ userId, chatId, projectId });

      // Assert
      expect(result).toEqual({ status: "project_archived" });
      expect((await readActivity(chatId)).projectId).toBeNull();
    });

    it("refuses another user's chat and another user's project", async () => {
      // Arrange
      const userId = await seedTestUser();
      const otherUserId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const foreignProjectId = await seedProject({ userId: otherUserId });
      const chatId = await seedChat({
        userId,
        createdAt: "2026-03-01 10:00:00",
      });
      const foreignChatId = await seedProjectChat({
        userId: otherUserId,
        projectId: foreignProjectId,
        lastMessageAt: "2026-03-04 10:00:00",
      });

      // Act and assert
      expect(
        await moveChat({ userId, chatId, projectId: foreignProjectId })
      ).toEqual({ status: "project_not_found" });
      expect(
        await moveChat({ userId, chatId: foreignChatId, projectId })
      ).toEqual({ status: "chat_not_found" });
      expect(
        await moveChat({ userId, chatId: foreignChatId, projectId: null })
      ).toEqual({ status: "chat_not_found" });
      expect((await readActivity(foreignChatId)).projectId).toBe(
        foreignProjectId
      );
    });

    it("answers project_not_found when the project is deleted meanwhile", async () => {
      // Arrange: a deletion that holds the project row and has not committed.
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      const chatId = await seedChat({
        userId,
        createdAt: "2026-03-01 10:00:00",
      });
      let moving: ReturnType<typeof moveChat> | undefined;

      // Act
      await db.transaction(async (tx) => {
        await tx.delete(project).where(eq(project.id, projectId));
        moving = moveChat({ userId, chatId, projectId });
        await new Promise((resolve) => setTimeout(resolve, 200));
      });

      // Assert
      expect(await moving).toEqual({ status: "project_not_found" });
      expect((await readActivity(chatId)).projectId).toBeNull();
    });
  });

  describe("counts and the archive", () => {
    it("counts chats and files and takes the newest chat time", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({
        userId,
        name: "Full",
        updatedAt: "2026-03-02 10:00:00",
      });
      const emptyId = await seedProject({
        userId,
        name: "Empty",
        updatedAt: "2026-03-01 10:00:00",
      });
      for (const lastMessageAt of [
        "2026-03-04 10:00:00",
        "2026-03-06 10:00:00",
        null,
      ]) {
        await seedProjectChat({ userId, projectId, lastMessageAt });
      }
      await seedProjectFile({ projectId, userId });
      await seedProjectFile({ projectId, userId });

      // Act
      const listed = await listProjects({ userId, isArchived: false });
      const one = await getProject({ userId, projectId });

      // Assert
      const full = {
        id: projectId,
        chatCount: 3,
        fileCount: 2,
        lastChatAt: new Date("2026-03-06T10:00:00Z"),
      };
      expect(listed).toMatchObject([
        full,
        { id: emptyId, chatCount: 0, fileCount: 0, lastChatAt: null },
      ]);
      expect(one).toMatchObject({ status: "ok", project: full });
    });

    it("splits the lists and keeps the first archive date", async () => {
      // Arrange
      const userId = await seedTestUser();
      const activeId = await seedProject({ userId });
      const archivedId = await seedProject({ userId });
      await archive(userId, archivedId);
      const readArchivedAt = async (): Promise<Date | null> => {
        const [row] = await db
          .select({ archivedAt: project.archivedAt })
          .from(project)
          .where(eq(project.id, archivedId));

        return row.archivedAt;
      };
      const firstDate = await readArchivedAt();

      // Act
      await new Promise((resolve) => setTimeout(resolve, 20));
      await archive(userId, archivedId);

      // Assert
      expect(await readArchivedAt()).toEqual(firstDate);
      expect(await listProjects({ userId, isArchived: false })).toMatchObject([
        { id: activeId },
      ]);
      expect(await listProjects({ userId, isArchived: true })).toMatchObject([
        { id: archivedId },
      ]);
      expect(await getProjectsByUserId({ userId })).toMatchObject([
        { id: activeId },
      ]);

      await updateProjectForUser({
        userId,
        projectId: archivedId,
        changes: { isArchived: false },
      });
      expect(await readArchivedAt()).toBeNull();
    });
  });

  describe("searching chats", () => {
    const search = async (
      userId: string,
      titleQuery: string,
      isInProjectOnly = false
    ): Promise<string[]> => {
      const result = await listChats({
        userId,
        limit: 20,
        after: null,
        titleQuery,
        isInProjectOnly,
      });

      return result.chats.map(({ title }) => title);
    };

    it("takes special characters literally and folds Cyrillic case", async () => {
      // Arrange
      const userId = await seedTestUser();
      const otherUserId = await seedTestUser();
      const titles = [
        "Отчёт ПРОДАЖИ",
        "100% ready",
        "100 ready",
        "a_b",
        "axb",
        "back\\slash",
        "отчет без точек",
      ];
      for (const [index, title] of titles.entries()) {
        await seedChat({
          userId,
          title,
          createdAt: `2026-03-0${index + 1} 10:00:00`,
        });
      }
      await seedChat({
        userId: otherUserId,
        title: "Отчёт чужой",
        createdAt: "2026-03-01 10:00:00",
      });

      // Act and assert
      expect(await search(userId, "отчёт продажи")).toEqual(["Отчёт ПРОДАЖИ"]);
      // "е" and "ё" find each other, in both directions and both cases.
      for (const query of ["отчет", "отчёт", "ОТЧЕТ", "ОТЧЁТ"]) {
        expect(await search(userId, query)).toEqual([
          "отчет без точек",
          "Отчёт ПРОДАЖИ",
        ]);
      }
      expect(await search(userId, "0%")).toEqual(["100% ready"]);
      expect(await search(userId, "a_b")).toEqual(["a_b"]);
      expect(await search(userId, "k\\s")).toEqual(["back\\slash"]);
      expect(await search(userId, "ready")).toEqual([
        "100 ready",
        "100% ready",
      ]);
    });

    it("keeps only project chats and pages with the filters", async () => {
      // Arrange
      const userId = await seedTestUser();
      const projectId = await seedProject({ userId });
      for (const title of ["plan one", "plan two"]) {
        await seedProjectChat({
          userId,
          projectId,
          title,
          lastMessageAt: null,
        });
      }
      await seedChat({
        userId,
        title: "plan outside",
        createdAt: "2026-03-09 10:00:00",
      });

      // Act
      const first = await listChats({
        userId,
        limit: 1,
        after: null,
        titleQuery: "plan",
        isInProjectOnly: true,
      });
      const [head] = first.chats;
      const second = await listChats({
        userId,
        limit: 5,
        after: { createdAt: head.createdAtText, id: head.id },
        titleQuery: "plan",
        isInProjectOnly: true,
      });

      // Assert
      expect(first.hasMore).toBe(true);
      expect(
        [...first.chats, ...second.chats].map(({ title }) => title).sort()
      ).toEqual(["plan one", "plan two"]);
      expect(second.hasMore).toBe(false);
    });
  });
});
