import {
  projectBadRequestDataSchema,
  projectConflictDataSchema,
} from "@/server/api/v1/_schemas/project";
import { projectFileConflictDataSchema } from "@/server/api/v1/_schemas/project-file";

/** The error of `POST /projects` that says why in `data.reason`. */
export const projectCreateConflictWithReason = {
  CONFLICT: {
    status: 409,
    message: "The project limit is reached.",
    data: projectConflictDataSchema,
  },
} as const;

/** The error of a project write that says why in `data.reason`. */
export const projectBadRequestWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The request cannot be accepted.",
    data: projectBadRequestDataSchema,
  },
} as const;

/** The 409 of `POST /projects/{projectId}/files`. */
export const projectFileConflictWithReason = {
  CONFLICT: {
    status: 409,
    message: "The file cannot be added.",
    data: projectFileConflictDataSchema,
  },
} as const;
