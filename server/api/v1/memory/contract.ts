import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  notFoundError,
  unauthorizedError,
} from "@/server/api/_kit/common-errors";
import {
  clearMemoryInputSchema,
  createMemoryFactInputSchema,
  getMemoryInputSchema,
  memoryFactIdInputSchema,
  memoryFactSchema,
  memoryListSchema,
  memorySchema,
  updateMemoryFactInputSchema,
  updateMemoryInputSchema,
} from "@/server/api/v1/_schemas/memory";
import {
  memoryBadRequestWithReason,
  memoryConflictWithReason,
  memoryForbiddenWithReason,
  memoryNotFoundWithReason,
} from "@/server/api/v1/_schemas/memory-errors";

const MEMORY_TAGS = ["memory"];

const NOTE =
  "404 when there is no such project or fact, which is also the answer for one of another account.";

const WRITE_NOTE =
  "400 `invalid_text` when the text is empty or longer than 240 characters after normalising. 409 `fact_exists` when the memory already holds the same text (letter case, spacing, quote marks and `ё` aside), 409 `memory_full` (with `data.limit`) when it has no room.";

export const memoryContract = {
  list: oc
    .errors({ ...unauthorizedError, ...memoryForbiddenWithReason })
    .route({
      method: "GET",
      path: "/memories",
      spec: callerAccess("required"),
      summary: "The user's memories with their sizes",
      description:
        "The account memory and one entry per project that is not archived, in the order of `GET /projects`.",
      tags: MEMORY_TAGS,
    })
    .output(memoryListSchema),

  get: oc
    .errors({
      ...unauthorizedError,
      ...memoryForbiddenWithReason,
      ...notFoundError,
    })
    .route({
      method: "GET",
      path: "/memory",
      spec: callerAccess("required"),
      summary: "One memory and its facts",
      description: `The facts in the order they were first written. ${NOTE}`,
      tags: MEMORY_TAGS,
    })
    .input(getMemoryInputSchema)
    .output(memorySchema),

  update: oc
    .errors({
      ...unauthorizedError,
      ...memoryForbiddenWithReason,
      ...notFoundError,
      ...memoryBadRequestWithReason,
    })
    .route({
      method: "PATCH",
      path: "/memory",
      spec: callerAccess("required"),
      inputStructure: "detailed",
      summary: "Turn remembering, or the search of past chats, on or off",
      description: `\`isEnabled\`: remembering; the stored facts stay either way, and turned on again, nothing written while it was off is read. \`isChatSearchEnabled\`: the account's search of past chats, which touches nothing remembered. Send at least one. ${NOTE}`,
      tags: MEMORY_TAGS,
    })
    .input(updateMemoryInputSchema)
    .output(memorySchema),

  clearFacts: oc
    .errors({
      ...unauthorizedError,
      ...memoryForbiddenWithReason,
      ...notFoundError,
    })
    .route({
      method: "DELETE",
      path: "/memory/facts",
      spec: callerAccess("required"),
      inputStructure: "detailed",
      successStatus: 204,
      summary: "Clear one memory",
      description: `Deletes every fact of the memory; what was written in chats before this is not read into it again. Needs \`confirm=true\`: without it, 400. ${NOTE}`,
      tags: MEMORY_TAGS,
    })
    .input(clearMemoryInputSchema),

  facts: {
    create: oc
      .errors({
        ...unauthorizedError,
        ...memoryForbiddenWithReason,
        ...notFoundError,
        ...memoryBadRequestWithReason,
        ...memoryConflictWithReason,
      })
      .route({
        method: "POST",
        path: "/memory/facts",
        spec: callerAccess("required"),
        successStatus: 201,
        summary: "Add a fact in the user's own words",
        description: `The body takes no other fields and the request no query (400). ${WRITE_NOTE} ${NOTE}`,
        tags: MEMORY_TAGS,
      })
      .input(createMemoryFactInputSchema)
      .output(memoryFactSchema),

    update: oc
      .errors({
        ...unauthorizedError,
        ...memoryForbiddenWithReason,
        ...memoryNotFoundWithReason,
        ...memoryBadRequestWithReason,
        ...memoryConflictWithReason,
      })
      .route({
        method: "PATCH",
        path: "/memory/facts/{factId}",
        spec: callerAccess("required"),
        summary: "Change or move a fact",
        description: `404 says what is gone in \`data.reason\`: \`fact_not_found\` or \`project_not_found\` (the one to move to). A real change makes the fact the user's own (\`origin: user\`, no source chat), and chats never change it again; a request that changes nothing writes nothing. ${WRITE_NOTE} ${NOTE}`,
        tags: MEMORY_TAGS,
      })
      .input(updateMemoryFactInputSchema)
      .output(memoryFactSchema),

    remove: oc
      .errors({
        ...unauthorizedError,
        ...memoryForbiddenWithReason,
        ...notFoundError,
      })
      .route({
        method: "DELETE",
        path: "/memory/facts/{factId}",
        spec: callerAccess("required"),
        successStatus: 204,
        summary: "Delete a fact",
        description: `A repeat answers 404, which a client treats as done. ${NOTE}`,
        tags: MEMORY_TAGS,
      })
      .input(memoryFactIdInputSchema),
  },
};
