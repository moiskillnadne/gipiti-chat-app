import { requireAuth } from "@/server/api/_kit/middleware";
import { toMemoryDto, toMemoryFactDto } from "@/server/api/v1/_mappers/memory";
import type { MemoryDto } from "@/server/api/v1/_schemas/memory";
import { v1 } from "@/server/api/v1/implementer";
import { readChatSearchFlag } from "@/server/http/read-chat-search-flag";
import { addFact } from "@/server/modules/memory/add-fact";
import {
  isChatSearchEnabledForUser,
  setChatSearchEnabled,
} from "@/server/modules/memory/chat-search-setting";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { deleteFact } from "@/server/modules/memory/delete-fact";
import {
  getMemory,
  type MemoryContent,
} from "@/server/modules/memory/get-memory";
import { listMemories } from "@/server/modules/memory/list-memories";
import { setMemoryEnabledForUser } from "@/server/modules/memory/set-memory-enabled-for-user";
import { updateFact } from "@/server/modules/memory/update-fact";

/** Postgres writes a uuid in lower case; a client may send it in upper case. */
const toProjectId = (projectId: string | null | undefined): string | null =>
  projectId?.toLowerCase() ?? null;

/** With the account's search setting, when the account has the search. */
const toMemoryResponse = async (
  userId: string,
  content: MemoryContent,
  hasChatSearch: boolean
): Promise<MemoryDto> =>
  hasChatSearch
    ? {
        ...toMemoryDto(content),
        isChatSearchEnabled: await isChatSearchEnabledForUser(userId),
      }
    : toMemoryDto(content);

export const memoryRouter = {
  list: v1.memory.list
    .use(requireAuth)
    .handler(({ context }) => listMemories(context.principal.userId)),

  get: v1.memory.get
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      const result = await getMemory({
        userId,
        projectId: toProjectId(input.projectId),
      });
      if (result.status === "project_not_found") {
        throw errors.NOT_FOUND();
      }
      return toMemoryResponse(
        userId,
        result.memory,
        await readChatSearchFlag(userId)
      );
    }),

  update: v1.memory.update
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      const scope = { userId, projectId: toProjectId(input.query?.projectId) };
      const { isEnabled, isChatSearchEnabled } = input.body;
      const hasChatSearch = await readChatSearchFlag(userId);

      // Refused before anything is written.
      if (isChatSearchEnabled !== undefined) {
        if (scope.projectId) {
          throw errors.BAD_REQUEST({ data: { reason: "unexpected_project" } });
        }
        if (!hasChatSearch) {
          throw errors.BAD_REQUEST({
            data: { reason: "chat_search_unavailable" },
          });
        }
        await setChatSearchEnabled(userId, isChatSearchEnabled);
      }

      const result =
        isEnabled === undefined
          ? await getMemory(scope)
          : await setMemoryEnabledForUser(scope, isEnabled);
      if (result.status === "project_not_found") {
        throw errors.NOT_FOUND();
      }
      return toMemoryResponse(userId, result.memory, hasChatSearch);
    }),

  clearFacts: v1.memory.clearFacts
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      const result = await clearMemory({
        userId,
        projectId: toProjectId(input.query.projectId),
      });
      if (result.status === "project_not_found") {
        throw errors.NOT_FOUND();
      }
    }),

  facts: {
    create: v1.memory.facts.create
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const { userId } = context.principal;
        // The body says where the fact goes; a query would be ignored.
        if (new URL(context.request.url).search !== "") {
          throw errors.BAD_REQUEST({ data: { reason: "unexpected_query" } });
        }
        const result = await addFact(
          { userId, projectId: toProjectId(input.projectId) },
          input.text
        );

        switch (result.status) {
          case "ok":
            return toMemoryFactDto(result.fact);
          case "project_not_found":
            throw errors.NOT_FOUND();
          case "invalid_text":
            throw errors.BAD_REQUEST({ data: { reason: "invalid_text" } });
          case "fact_exists":
            throw errors.CONFLICT({ data: { reason: "fact_exists" } });
          case "memory_full":
            throw errors.CONFLICT({
              data: { reason: "memory_full", limit: result.limit },
            });
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),

    update: v1.memory.facts.update
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const { userId } = context.principal;
        const result = await updateFact({
          userId,
          ...input,
          ...(input.projectId !== undefined && {
            projectId: toProjectId(input.projectId),
          }),
        });

        switch (result.status) {
          case "ok":
            return toMemoryFactDto(result.fact);
          case "fact_not_found":
          case "project_not_found":
            throw errors.NOT_FOUND({ data: { reason: result.status } });
          case "invalid_text":
            throw errors.BAD_REQUEST({ data: { reason: "invalid_text" } });
          case "fact_exists":
            throw errors.CONFLICT({ data: { reason: "fact_exists" } });
          case "memory_full":
            throw errors.CONFLICT({
              data: { reason: "memory_full", limit: result.limit },
            });
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),

    remove: v1.memory.facts.remove
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const { userId } = context.principal;
        const result = await deleteFact({ userId, factId: input.factId });
        if (result.status === "fact_not_found") {
          throw errors.NOT_FOUND();
        }
      }),
  },
};
