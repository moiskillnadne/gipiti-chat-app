import {
  projectBadRequestDataSchema,
  projectConflictDataSchema,
} from "@/server/api/v1/_schemas/project";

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
