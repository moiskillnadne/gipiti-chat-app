/**
 * Over MCP Linear answers `RetrieveEntities` with indented text that looks like
 * YAML and is not: values are not quoted, so no YAML library can read it.
 *
 *     entities:
 *      -
 *       id: …
 *       title: API v1: endpoints
 *       team:
 *        name: …
 *       entityName: Issue
 *
 * Titles are written by other people, so the reading is strict: only an
 * entity's own fields are taken, and whatever could be one value posing as
 * another field or entity costs the entity its label.
 */

const LIST_LINE = "entities:";
const ENTITY_LINE_PATTERN = /^ -\s*$/;
const FIELD_LINE_PATTERN = /^ {2}([A-Za-z][A-Za-z0-9_]*):(?: (.*))?$/;
const LINE_BREAK_PATTERN = /\r?\n/;

const WANTED_FIELDS = [
  "id",
  "type",
  "entityName",
  "identifier",
  "title",
  "name",
] as const;

type WantedField = (typeof WANTED_FIELDS)[number];

export type LinearTextEntity = Partial<Record<WantedField, string>>;

type Draft = { fields: LinearTextEntity; isBroken: boolean };

const isWanted = (key: string): key is WantedField =>
  (WANTED_FIELDS as readonly string[]).includes(key);

/** The entities of the text; a line of each entry may only be its own. */
const readDrafts = (lines: readonly string[]): Draft[] => {
  const drafts: Draft[] = [];
  let isAfterWanted = false;
  for (const line of lines) {
    if (line.trim() === "") {
      continue;
    }
    if (ENTITY_LINE_PATTERN.test(line)) {
      drafts.push({ fields: {}, isBroken: false });
      isAfterWanted = false;
      continue;
    }
    const draft = drafts.at(-1);
    if (!draft) {
      continue;
    }
    const field = FIELD_LINE_PATTERN.exec(line);
    if (!field) {
      // Right after a value we take, anything else continues that value.
      // Elsewhere it belongs to a nested object or a long text.
      draft.isBroken ||= isAfterWanted;
      continue;
    }
    const [, key = "", value = ""] = field;
    isAfterWanted = isWanted(key);
    if (isWanted(key)) {
      draft.isBroken ||= draft.fields[key] !== undefined;
      draft.fields[key] = value;
    }
  }

  return drafts;
};

/**
 * Null when the text is not this format. No entity is returned when there are
 * more of them than were asked for: something in a value posed as one.
 */
export const parseLinearText = (
  text: string,
  maxEntities: number
): LinearTextEntity[] | null => {
  const lines = text.split(LINE_BREAK_PATTERN);
  const start = lines.indexOf(LIST_LINE);
  if (start === -1) {
    return null;
  }
  const drafts = readDrafts(lines.slice(start + 1));
  if (drafts.length > maxEntities) {
    return [];
  }
  const ids = drafts.map(({ fields }) => fields.id);

  return drafts
    .filter(
      ({ fields: { id }, isBroken }) =>
        !isBroken && ids.indexOf(id) === ids.lastIndexOf(id)
    )
    .map(({ fields }) => fields);
};
