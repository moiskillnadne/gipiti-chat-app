import type { MediaSettingKey } from "./model-settings";

export type PickerView = "home" | "all" | "old" | "thinking" | MediaSettingKey;

const PARENT_VIEWS: Readonly<Record<PickerView, PickerView | null>> = {
  home: null,
  all: "home",
  old: "all",
  thinking: "home",
  aspectRatio: "home",
  quality: "home",
  duration: "home",
  resolution: "home",
  mode: "home",
};

/** Where the back arrow leads; null on the first screen. */
export function getParentView(view: PickerView): PickerView | null {
  return PARENT_VIEWS[view];
}

function getViewDepth(view: PickerView): number {
  const parentView = getParentView(view);
  return parentView === null ? 0 : getViewDepth(parentView) + 1;
}

/** 1 when `to` lies deeper than `from`, else -1: the side the new screen slides in from. */
export function getViewDirection(from: PickerView, to: PickerView): 1 | -1 {
  return getViewDepth(to) > getViewDepth(from) ? 1 : -1;
}
