const CAMEL_BOUNDARY_PATTERN = /([a-z0-9])([A-Z])/g;
const SEPARATOR_PATTERN = /[_\-.]+/g;

/** "create_event" and "CreateEvent" both read as "create event". */
export const formatToolName = (name: string): string =>
  name
    .replace(CAMEL_BOUNDARY_PATTERN, "$1 $2")
    .replace(SEPARATOR_PATTERN, " ")
    .trim()
    .toLowerCase();
