import { requireAuth } from "@/server/api/_kit/middleware";
import { decodeCursor, encodeCursor } from "@/server/api/_kit/pagination";
import { toChatDto } from "@/server/api/v1/_mappers/chat";
import { toProjectDto } from "@/server/api/v1/_mappers/project";
import { toProjectFileDto } from "@/server/api/v1/_mappers/project-file";
import { v1 } from "@/server/api/v1/implementer";
import { scheduleProjectFileText } from "@/server/http/schedule-project-file-text";
import { attachUploadToProject } from "@/server/modules/projects/attach-upload-to-project";
import { createProjectForUser } from "@/server/modules/projects/create-project-for-user";
import { deleteProjectFileForUser } from "@/server/modules/projects/delete-project-file-for-user";
import { deleteProjectForUser } from "@/server/modules/projects/delete-project-for-user";
import { getProject } from "@/server/modules/projects/get-project";
import { toContextEntries } from "@/server/modules/projects/instructions";
import { listProjectChats } from "@/server/modules/projects/list-project-chats";
import { listProjectFiles } from "@/server/modules/projects/list-project-files";
import { listProjects } from "@/server/modules/projects/list-projects";
import { updateProjectForUser } from "@/server/modules/projects/update-project-for-user";

export const projectsRouter = {
  list: v1.projects.list
    .use(requireAuth)
    .handler(async ({ input, context }) => ({
      items: (
        await listProjects({
          userId: context.principal.userId,
          isArchived: input?.archived === "true",
        })
      ).map(toProjectDto),
    })),

  create: v1.projects.create
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      if (
        input.instructions !== undefined &&
        input.contextEntries !== undefined
      ) {
        throw errors.BAD_REQUEST({
          data: { reason: "instructions_and_context_entries" },
        });
      }

      const result = await createProjectForUser({
        userId: context.principal.userId,
        name: input.name,
        description: input.description,
        swatch: input.swatch,
        contextEntries:
          input.instructions === undefined
            ? input.contextEntries
            : toContextEntries(input.instructions),
        isDefault: input.isDefault,
      });

      switch (result.status) {
        case "created":
          return toProjectDto(result.project);
        case "project_limit_reached":
          throw errors.CONFLICT({
            data: { reason: "project_limit_reached", limit: result.limit },
          });
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  get: v1.projects.get
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await getProject({
        userId: context.principal.userId,
        projectId: input.projectId,
      });

      switch (result.status) {
        case "ok":
          return toProjectDto(result.project);
        case "project_not_found":
          throw errors.NOT_FOUND();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  update: v1.projects.update
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { projectId, instructions, ...changes } = input;
      if (instructions !== undefined && changes.contextEntries !== undefined) {
        throw errors.BAD_REQUEST({
          data: { reason: "instructions_and_context_entries" },
        });
      }

      const result = await updateProjectForUser({
        userId: context.principal.userId,
        projectId,
        changes:
          instructions === undefined
            ? changes
            : { ...changes, contextEntries: toContextEntries(instructions) },
      });

      switch (result.status) {
        case "ok":
          return toProjectDto(result.project);
        case "project_not_found":
          throw errors.NOT_FOUND();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  remove: v1.projects.remove
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await deleteProjectForUser({
        userId: context.principal.userId,
        projectId: input.projectId,
      });

      switch (result.status) {
        case "deleted":
          return;
        case "project_not_found":
          throw errors.NOT_FOUND();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  chats: {
    list: v1.projects.chats.list
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const decoded =
          input.cursor === undefined ? null : decodeCursor(input.cursor);
        if (decoded?.status === "invalid") {
          throw errors.BAD_REQUEST({ data: { reason: "invalid_cursor" } });
        }

        const result = await listProjectChats({
          userId: context.principal.userId,
          projectId: input.projectId,
          limit: input.limit,
          after: decoded?.position ?? null,
        });
        if (result.status === "project_not_found") {
          throw errors.NOT_FOUND();
        }
        const lastChat = result.chats.at(-1);

        return {
          items: result.chats.map(toChatDto),
          nextCursor:
            result.hasMore && lastChat
              ? encodeCursor({
                  createdAt: lastChat.positionText,
                  id: lastChat.id,
                })
              : null,
        };
      }),
  },

  files: {
    list: v1.projects.files.list
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const result = await listProjectFiles({
          userId: context.principal.userId,
          projectId: input.projectId,
        });

        switch (result.status) {
          case "ok":
            return { items: result.files.map(toProjectFileDto) };
          case "project_not_found":
            throw errors.NOT_FOUND();
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),

    attach: v1.projects.files.attach
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const result = await attachUploadToProject({
          userId: context.principal.userId,
          projectId: input.projectId,
          uploadId: input.uploadId,
        });

        switch (result.status) {
          case "attached":
            scheduleProjectFileText(result.file);
            return toProjectFileDto(result.file);
          case "file_limit_reached":
            throw errors.CONFLICT({
              data: {
                reason: "project_file_limit_reached",
                limit: result.limit,
              },
            });
          case "project_not_found":
            throw errors.NOT_FOUND();
          case "upload_unavailable":
            throw errors.CONFLICT({ data: { reason: "upload_not_found" } });
          case "upload_rejected":
            switch (result.reason) {
              case "empty_file":
                throw errors.BAD_REQUEST({ data: { reason: "empty_file" } });
              case "file_too_large":
                throw errors.PAYLOAD_TOO_LARGE({
                  data: {
                    reason: "file_too_large",
                    maxSizeBytes: result.maxSizeBytes,
                  },
                });
              default:
                throw errors.UNSUPPORTED_MEDIA_TYPE({
                  data: { reason: "unsupported_type" },
                });
            }
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),

    remove: v1.projects.files.remove
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const result = await deleteProjectFileForUser({
          userId: context.principal.userId,
          projectId: input.projectId,
          fileId: input.fileId,
        });

        switch (result.status) {
          case "deleted":
            return;
          case "file_not_found":
            throw errors.NOT_FOUND();
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),
  },
};
