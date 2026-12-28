/**
 * How one argument of a proposed change reads on the card. Nothing that is sent
 * is hidden: what cannot be shortened without loss is printed in full.
 */

export type ArgumentTexts = {
  /** Shown for `null`, which is sent and often clears a field. */
  empty: string;
  /** Names of the entity types a `{ type, id }` reference may have. */
  entityTypes: Readonly<Record<string, string>>;
};

/** Fields whose value alone says what an object holding only it means. */
const SELF_EXPLAINING_KEYS = new Set([
  "name",
  "type",
  "date",
  "dateTime",
  "email",
]);

/** Keys of a nested object whose string is an id. */
const NESTED_ID_KEYS = new Set(["id", "columnId"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isScalar = (value: unknown): value is string | number =>
  typeof value === "string" || typeof value === "number";

const isBlank = (value: unknown): boolean =>
  typeof value === "string" && value.trim() === "";

const labelOf = (id: string, labels: Record<string, string>): string | null =>
  Object.hasOwn(labels, id) ? (labels[id] ?? null) : null;

/** A short text for a reference or a one-field object, else null. */
const shortenObject = (
  value: Record<string, unknown>,
  labels: Record<string, string>,
  texts: ArgumentTexts
): string | null => {
  const keys = Object.keys(value);
  const { id, type } = value;
  // A blank would read as nothing at all: such an object is printed in full.
  if (Object.values(value).some(isBlank)) {
    return null;
  }
  if (keys.length === 1) {
    const [key = ""] = keys;
    if (key === "id" && typeof id === "string") {
      return labelOf(id, labels) ?? id;
    }
    const only = value[key];

    return SELF_EXPLAINING_KEYS.has(key) && isScalar(only)
      ? String(only)
      : null;
  }
  if (keys.length === 2 && typeof id === "string" && typeof type === "string") {
    const typeName = Object.hasOwn(texts.entityTypes, type)
      ? texts.entityTypes[type]
      : type;

    return `${typeName}: ${labelOf(id, labels) ?? id}`;
  }

  return null;
};

export const formatArgumentValue = (
  value: unknown,
  labels: Record<string, string>,
  texts: ArgumentTexts
): string => {
  if (typeof value === "string") {
    return isBlank(value) ? texts.empty : value;
  }
  if (value === null) {
    return texts.empty;
  }
  if (Array.isArray(value)) {
    if (value.every(isScalar)) {
      return value.every(isBlank) ? texts.empty : value.join(", ");
    }
    const lines = value.map((item) =>
      isRecord(item) ? shortenObject(item, labels, texts) : null
    );
    if (lines.every((line) => line !== null)) {
      return lines.join("\n");
    }
  } else if (isRecord(value)) {
    const short = shortenObject(value, labels, texts);
    if (short !== null) {
      return short;
    }
  }

  // Printed in full; an id that has a name gets it next to it.
  return JSON.stringify(
    value,
    (key, entry: unknown) => {
      const label =
        NESTED_ID_KEYS.has(key) && typeof entry === "string"
          ? labelOf(entry, labels)
          : null;

      return label ? `${entry} (${label})` : entry;
    },
    2
  );
};

/**
 * Arguments whose plain string is an id. Only these take a name: any other text
 * that happens to equal an id is shown as it is.
 */
const ID_ARGUMENTS = new Set([
  "eventId",
  // YouGile's; `users` and `subtasks` are lists, labelled only as a whole.
  "id",
  "users",
  "subtasks",
  "parentTaskId",
  "parentId",
  "beforeId",
  "projectId",
  "chatId",
]);

export const formatArgument = (
  name: string,
  value: unknown,
  labels: Record<string, string>,
  texts: ArgumentTexts
): string =>
  ID_ARGUMENTS.has(name) && typeof value === "string"
    ? (labelOf(value, labels) ?? formatArgumentValue(value, labels, texts))
    : formatArgumentValue(value, labels, texts);
