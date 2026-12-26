import { requireAuth } from "@/server/api/_kit/middleware";
import { toMemoryDto, toMemoryFactDto } from "@/server/api/v1/_mappers/memory";
import { v1 } from "@/server/api/v1/implementer";
import { isMemoryEnabledForUser } from "@/server/http/is-memory-enabled";
import { addFact } from "@/server/modules/memory/add-fact";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { deleteFact } from "@/server/modules/memory/delete-fact";
import { getMemory } from "@/server/modules/memory/get-memory";
import { listMemories } from "@/server/modules/memory/list-memories";
import { setMemoryEnabledForUser } from "@/server/modules/memory/set-memory-enabled-for-user";
import { updateFact } from "@/server/modules/memory/update-fact";

const UNAVAILABLE = { data: { reason: "memory_unavailable" } };

/** Postgres writes a uuid in lower case; a client may send it in upper case. */
const toProjectId = (projectId: string | null | undefined): string | null =>
  projectId?.toLowerCase() ?? null;

export const memoryRouter = {
  list: v1.memory.list.use(requireAuth).handler(async ({ context, errors }) => {
    const { userId } = context.principal;
    if (!(await isMemoryEnabledForUser(userId))) {
      throw errors.FORBIDDEN(UNAVAILABLE);
    }
    return listMemories(userId);
  }),

  get: v1.memory.get
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      if (!(await isMemoryEnabledForUser(userId))) {
        throw errors.FORBIDDEN(UNAVAILABLE);
      }
      const result = await getMemory({
        userId,
        projectId: toProjectId(input.projectId),
      });
      if (result.status === "project_not_found") {
        throw errors.NOT_FOUND();
      }
      return toMemoryDto(result.memory);
    }),

  update: v1.memory.update
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      if (!(await isMemoryEnabledForUser(userId))) {
        throw errors.FORBIDDEN(UNAVAILABLE);
      }
      const result = await setMemoryEnabledForUser(
        { userId, projectId: toProjectId(input.query?.projectId) },
        input.body.isEnabled
      );
      if (result.status === "project_not_found") {
        throw errors.NOT_FOUND();
      }
      return toMemoryDto(result.memory);
    }),

  clearFacts: v1.memory.clearFacts
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      if (!(await isMemoryEnabledForUser(userId))) {
        throw errors.FORBIDDEN(UNAVAILABLE);
      }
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
        if (!(await isMemoryEnabledForUser(userId))) {
          throw errors.FORBIDDEN(UNAVAILABLE);
        }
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
        if (!(await isMemoryEnabledForUser(userId))) {
          throw errors.FORBIDDEN(UNAVAILABLE);
        }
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
        if (!(await isMemoryEnabledForUser(userId))) {
          throw errors.FORBIDDEN(UNAVAILABLE);
        }
        const result = await deleteFact({ userId, factId: input.factId });
        if (result.status === "fact_not_found") {
          throw errors.NOT_FOUND();
        }
      }),
  },
};
