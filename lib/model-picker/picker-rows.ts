import { getSuccessorId } from "@/lib/ai/model-lineage";
import type { MeterLevel } from "@/lib/ai/model-performance";
import {
  getAnswerSeconds,
  getModelPerformance,
  getPriceLevel,
  getSpeedLevel,
  getTypicalAnswerUsd,
  TEXT_MODEL_POPULARITY,
} from "@/lib/ai/model-performance";
import type { ChatModel } from "@/lib/ai/models";
import {
  isImageGenerationModel,
  isVideoGenerationModel,
} from "@/lib/ai/models";

export type ModelKind = "text" | "image" | "video";
export type PickerSort = "popular" | "fast" | "slow" | "cheap" | "pricey";
export type SortColumn = "speed" | "price";
export type CaretDirection = "up" | "down";

export type PickerModelRow = {
  model: ChatModel;
  isOld: boolean;
  /** The current model that replaced an old one; undefined for current models. */
  successor: ChatModel | undefined;
  /** null for image/video models and for text models without numbers. */
  speedLevel: MeterLevel | null;
  priceLevel: MeterLevel | null;
  answerSeconds: number | null;
  isSpeedEstimated: boolean;
};

export type OldVersionsEntry = {
  count: number;
  /** The selected model, when it is an old model of this tab. */
  selectedOldModel: ChatModel | undefined;
};

export type SearchResults = {
  current: PickerModelRow[];
  old: PickerModelRow[];
};

type ListArgs = {
  models: readonly ChatModel[];
  kind: ModelKind;
  sort: PickerSort;
};

const POPULARITY_INDEX: ReadonlyMap<string, number> = new Map(
  TEXT_MODEL_POPULARITY.map((modelId, index) => [modelId, index])
);

/** Sorts a model after every listed one (finite, so differences are never NaN). */
const UNLISTED_POPULARITY = Number.MAX_SAFE_INTEGER;

export function getModelKind(modelId: string): ModelKind {
  if (isImageGenerationModel(modelId)) {
    return "image";
  }
  if (isVideoGenerationModel(modelId)) {
    return "video";
  }
  return "text";
}

/** Rows in input order. A model is old only when its successor is in `models`. */
export function buildPickerRows(
  models: readonly ChatModel[]
): PickerModelRow[] {
  const modelsById = new Map(models.map((model) => [model.id, model]));

  return models.map((model): PickerModelRow => {
    const successorId = getSuccessorId(model.id);
    const successor =
      successorId === undefined ? undefined : modelsById.get(successorId);
    const performance =
      getModelKind(model.id) === "text"
        ? getModelPerformance(model.id)
        : undefined;

    if (performance === undefined) {
      return {
        model,
        isOld: successor !== undefined,
        successor,
        speedLevel: null,
        priceLevel: null,
        answerSeconds: null,
        isSpeedEstimated: false,
      };
    }

    const answerSeconds = getAnswerSeconds(performance);

    return {
      model,
      isOld: successor !== undefined,
      successor,
      speedLevel: getSpeedLevel(answerSeconds),
      priceLevel: getPriceLevel(getTypicalAnswerUsd(performance)),
      answerSeconds,
      isSpeedEstimated: performance.isSpeedEstimated,
    };
  });
}

/** Popularity of a row; an old model takes the one of its successor. */
function getPopularityIndex(row: PickerModelRow): number {
  const popularModelId = row.successor?.id ?? row.model.id;
  return POPULARITY_INDEX.get(popularModelId) ?? UNLISTED_POPULARITY;
}

function getTypicalUsd(row: PickerModelRow): number | null {
  if (getModelKind(row.model.id) !== "text") {
    return null;
  }
  const performance = getModelPerformance(row.model.id);
  return performance === undefined ? null : getTypicalAnswerUsd(performance);
}

type IndexedRow = { row: PickerModelRow; inputIndex: number };

function compareByPopularity(first: IndexedRow, second: IndexedRow): number {
  const popularityDifference =
    getPopularityIndex(first.row) - getPopularityIndex(second.row);
  if (popularityDifference !== 0) {
    return popularityDifference;
  }
  return first.inputIndex - second.inputIndex;
}

/** Compares by a number, rows without one go last; ties fall to popularity. */
function compareByMetric(
  getMetric: (row: PickerModelRow) => number | null,
  direction: 1 | -1
): (first: IndexedRow, second: IndexedRow) => number {
  return (first, second) => {
    const firstMetric = getMetric(first.row);
    const secondMetric = getMetric(second.row);

    if (firstMetric === null || secondMetric === null) {
      if (firstMetric === secondMetric) {
        return compareByPopularity(first, second);
      }
      return firstMetric === null ? 1 : -1;
    }
    if (firstMetric === secondMetric) {
      return compareByPopularity(first, second);
    }
    return (firstMetric - secondMetric) * direction;
  };
}

/**
 * Sorts rows without mutating them. Rows without numbers go last in both
 * directions; ties fall back to popularity, then input order. An old row takes
 * its successor's popularity. Image and video rows have no numbers, so any
 * sort on them gives the popular order.
 */
export function sortRows(
  rows: readonly PickerModelRow[],
  sort: PickerSort
): PickerModelRow[] {
  const comparators: Record<
    PickerSort,
    (first: IndexedRow, second: IndexedRow) => number
  > = {
    popular: compareByPopularity,
    fast: compareByMetric((row) => row.answerSeconds, 1),
    slow: compareByMetric((row) => row.answerSeconds, -1),
    cheap: compareByMetric(getTypicalUsd, 1),
    pricey: compareByMetric(getTypicalUsd, -1),
  };

  return rows
    .map((row, inputIndex): IndexedRow => ({ row, inputIndex }))
    .sort(comparators[sort])
    .map(({ row }) => row);
}

/**
 * First click on speed gives "fast", then it flips fast ↔ slow;
 * price: "cheap", then cheap ↔ pricey.
 */
export function nextSortForHeader(
  column: SortColumn,
  sort: PickerSort
): PickerSort {
  if (column === "speed") {
    return sort === "fast" ? "slow" : "fast";
  }
  return sort === "cheap" ? "pricey" : "cheap";
}

/**
 * Which caret of a column header is active: speed: slow → "up", fast → "down";
 * price: cheap → "up", pricey → "down"; null when the column is not the sort.
 */
export function getActiveCaret(
  column: SortColumn,
  sort: PickerSort
): CaretDirection | null {
  if (column === "speed") {
    if (sort === "slow") {
      return "up";
    }
    return sort === "fast" ? "down" : null;
  }
  if (sort === "cheap") {
    return "up";
  }
  return sort === "pricey" ? "down" : null;
}

function buildKindRows(args: ListArgs, isOld: boolean): PickerModelRow[] {
  // Successors are looked up among every model the picker has, not only the tab's.
  const rows = buildPickerRows(args.models).filter(
    (row) => row.isOld === isOld && getModelKind(row.model.id) === args.kind
  );
  return sortRows(rows, args.sort);
}

/**
 * Current models of one tab. "Old" is decided relative to `models` (a model is
 * old only when its successor is in it), so pass the full list, not one tab.
 */
export function buildMainList(args: ListArgs): PickerModelRow[] {
  return buildKindRows(args, false);
}

/**
 * Old models of one tab, each with its successor. "Old" is decided relative to
 * `models`, so pass the full list, not one tab.
 */
export function buildOldList(args: ListArgs): PickerModelRow[] {
  return buildKindRows(args, true);
}

/** null when the tab has no old models. */
export function describeOldVersionsEntry(args: {
  models: readonly ChatModel[];
  kind: ModelKind;
  selectedId: string;
}): OldVersionsEntry | null {
  const oldModels = buildOldList({
    models: args.models,
    kind: args.kind,
    sort: "popular",
  }).map((row) => row.model);

  if (oldModels.length === 0) {
    return null;
  }
  return {
    count: oldModels.length,
    selectedOldModel: oldModels.find((model) => model.id === args.selectedId),
  };
}

/** Search results follow the tab order: text, image, video. */
const SEARCH_KIND_RANK: Readonly<Record<ModelKind, number>> = {
  text: 0,
  image: 1,
  video: 2,
};

function getSearchRank(modelId: string): number {
  return SEARCH_KIND_RANK[getModelKind(modelId)];
}

function sortAcrossKinds(rows: readonly PickerModelRow[]): PickerModelRow[] {
  return rows
    .map((row, inputIndex): IndexedRow => ({ row, inputIndex }))
    .sort((first, second) => {
      const kindDifference =
        getSearchRank(first.row.model.id) - getSearchRank(second.row.model.id);
      return kindDifference === 0
        ? compareByPopularity(first, second)
        : kindDifference;
    })
    .map(({ row }) => row);
}

/**
 * Every kind; case-insensitive substring of the displayed name; current first,
 * then old. Empty query → both empty.
 */
export function searchModels(args: {
  models: readonly ChatModel[];
  query: string;
  getName: (model: ChatModel) => string;
}): SearchResults {
  const normalizedQuery = args.query.trim().toLowerCase();
  if (normalizedQuery === "") {
    return { current: [], old: [] };
  }

  const matchingRows = buildPickerRows(args.models).filter((row) =>
    args.getName(row.model).toLowerCase().includes(normalizedQuery)
  );

  return {
    current: sortAcrossKinds(matchingRows.filter((row) => !row.isOld)),
    old: sortAcrossKinds(matchingRows.filter((row) => row.isOld)),
  };
}
