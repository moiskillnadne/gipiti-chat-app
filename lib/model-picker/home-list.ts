import type { ChatModel } from "@/lib/ai/models";
import type { ModelKind, PickerModelRow } from "./picker-rows";
import { buildMainList, buildPickerRows, getModelKind } from "./picker-rows";

export const HOME_MODEL_COUNT = 5;

/**
 * The short list of the first screen: the most popular current models of the
 * tab. A selected model of this tab that is not among them (also an old
 * version) comes first and takes one place.
 */
export function buildHomeList(args: {
  models: readonly ChatModel[];
  kind: ModelKind;
  selectedId: string;
}): PickerModelRow[] {
  const popularRows = buildMainList({
    models: args.models,
    kind: args.kind,
    sort: "popular",
  }).slice(0, HOME_MODEL_COUNT);

  if (popularRows.some((row) => row.model.id === args.selectedId)) {
    return popularRows;
  }

  const selectedRow = buildPickerRows(args.models).find(
    (row) =>
      row.model.id === args.selectedId &&
      getModelKind(row.model.id) === args.kind
  );
  if (!selectedRow) {
    return popularRows;
  }
  return [selectedRow, ...popularRows.slice(0, HOME_MODEL_COUNT - 1)];
}
