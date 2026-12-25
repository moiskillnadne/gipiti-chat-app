import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  forbiddenError,
  notFoundError,
  unauthorizedError,
} from "@/server/api/_kit/common-errors";
import { chatListSchema } from "@/server/api/v1/_schemas/chat";
import { chatListBadRequestWithReason } from "@/server/api/v1/_schemas/chat-errors";
import {
  createProjectInputSchema,
  projectChatListInputSchema,
  projectIdInputSchema,
  projectListInputSchema,
  projectListSchema,
  projectSchema,
  updateProjectInputSchema,
} from "@/server/api/v1/_schemas/project";
import {
  projectBadRequestWithReason,
  projectCreateConflictWithReason,
  projectFileConflictWithReason,
} from "@/server/api/v1/_schemas/project-errors";
import {
  attachProjectFileInputSchema,
  projectFileIdInputSchema,
  projectFileListSchema,
  projectFileSchema,
} from "@/server/api/v1/_schemas/project-file";
import {
  uploadEmptyFileWithReason,
  uploadTooLargeWithData,
  uploadUnsupportedTypeWithData,
} from "@/server/api/v1/_schemas/upload-errors";

const PROJECTS_TAGS = ["projects"];

const OWNERSHIP_NOTE =
  "404 when there is no such project, which is also the answer for a project of another account.";

export const projectsContract = {
  list: oc
    .errors({ ...unauthorizedError })
    .route({
      method: "GET",
      path: "/projects",
      spec: callerAccess("required"),
      summary: "The user's projects",
      description:
        "The caller's projects as one list, most recently changed first, without the archived ones (`archived=true` returns only those). Needs an access token or a browser session.",
      tags: PROJECTS_TAGS,
    })
    .input(projectListInputSchema)
    .output(projectListSchema),

  create: oc
    .errors({
      ...unauthorizedError,
      ...forbiddenError,
      ...projectBadRequestWithReason,
      ...projectCreateConflictWithReason,
    })
    .route({
      method: "POST",
      path: "/projects",
      spec: callerAccess("required"),
      successStatus: 201,
      summary: "Create a project",
      description:
        "With `isDefault: true` the flag is cleared on the caller's other projects in the same step. 409 `project_limit_reached` (with `data.limit`) when the caller already has the most projects a user may have; archived projects count. 400 `instructions_and_context_entries` when both are sent.",
      tags: PROJECTS_TAGS,
    })
    .input(createProjectInputSchema)
    .output(projectSchema),

  get: oc
    .errors({ ...unauthorizedError, ...notFoundError })
    .route({
      method: "GET",
      path: "/projects/{projectId}",
      spec: callerAccess("required"),
      summary: "One project",
      description: `Needs an access token or a browser session. ${OWNERSHIP_NOTE}`,
      tags: PROJECTS_TAGS,
    })
    .input(projectIdInputSchema)
    .output(projectSchema),

  update: oc
    .errors({
      ...unauthorizedError,
      ...forbiddenError,
      ...notFoundError,
      ...projectBadRequestWithReason,
    })
    .route({
      method: "PATCH",
      path: "/projects/{projectId}",
      spec: callerAccess("required"),
      summary: "Change a project",
      description: `Changes the fields that are present and leaves the others. \`null\` clears \`description\` or \`swatch\`. An empty body changes nothing. \`isDefault: true\` moves the default to this project in one step. 400 \`instructions_and_context_entries\` when both are sent. ${OWNERSHIP_NOTE}`,
      tags: PROJECTS_TAGS,
    })
    .input(updateProjectInputSchema)
    .output(projectSchema),

  remove: oc
    .errors({ ...unauthorizedError, ...forbiddenError, ...notFoundError })
    .route({
      method: "DELETE",
      path: "/projects/{projectId}",
      spec: callerAccess("required"),
      successStatus: 204,
      summary: "Delete a project",
      description: `Deletes the project and its file records. ${OWNERSHIP_NOTE}`,
      tags: PROJECTS_TAGS,
    })
    .input(projectIdInputSchema),

  chats: {
    list: oc
      .errors({
        ...unauthorizedError,
        ...notFoundError,
        ...chatListBadRequestWithReason,
      })
      .route({
        method: "GET",
        path: "/projects/{projectId}/chats",
        spec: callerAccess("required"),
        summary: "The chats of a project, by last activity",
        description: `One page of the project's chats, the most recently active first, also for an archived project. Pages as \`GET /chats\` does. 400 \`invalid_cursor\` when \`cursor\` is not one this API gave out. ${OWNERSHIP_NOTE}`,
        tags: PROJECTS_TAGS,
      })
      .input(projectChatListInputSchema)
      .output(chatListSchema),
  },

  files: {
    list: oc
      .errors({ ...unauthorizedError, ...notFoundError })
      .route({
        method: "GET",
        path: "/projects/{projectId}/files",
        spec: callerAccess("required"),
        summary: "The files of a project",
        description: `All the project's files as one list, newest first. Needs an access token or a browser session. ${OWNERSHIP_NOTE}`,
        tags: PROJECTS_TAGS,
      })
      .input(projectIdInputSchema)
      .output(projectFileListSchema),

    attach: oc
      .errors({
        ...unauthorizedError,
        ...forbiddenError,
        ...notFoundError,
        ...uploadEmptyFileWithReason,
        ...projectFileConflictWithReason,
        ...uploadTooLargeWithData,
        ...uploadUnsupportedTypeWithData,
      })
      .route({
        method: "POST",
        path: "/projects/{projectId}/files",
        spec: callerAccess("required"),
        successStatus: 201,
        summary: "Add an uploaded file to a project",
        description: [
          `Makes a project file from a \`ready\` upload of the caller's made for \`project_file\` (see \`POST /uploads\`). Sending the same upload again returns the same file. ${OWNERSHIP_NOTE}`,
          "",
          "409 `upload_not_found` when the upload is unknown, another account's, made for another purpose, not finished, or already a file once (a deleted file's upload cannot be attached again; only a replay into the same project returns the file). 409 `project_file_limit_reached` (with `data.limit`) when the project already has the most files it may have. 400 `empty_file`, 413 and 415 when the upload was refused at `complete`.",
        ].join("\n"),
        tags: PROJECTS_TAGS,
      })
      .input(attachProjectFileInputSchema)
      .output(projectFileSchema),

    remove: oc
      .errors({ ...unauthorizedError, ...forbiddenError, ...notFoundError })
      .route({
        method: "DELETE",
        path: "/projects/{projectId}/files/{fileId}",
        spec: callerAccess("required"),
        successStatus: 204,
        summary: "Delete a project file",
        description:
          "Deletes the file's record and, as far as the file store allows, the stored file. 404 when there is no such file in the caller's project, which is also the answer for another account's file.",
        tags: PROJECTS_TAGS,
      })
      .input(projectFileIdInputSchema),
  },
};
