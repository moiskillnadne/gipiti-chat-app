"use client";

import { useTranslations } from "@/lib/i18n/translate";
import type {
  ModelKind,
  OldVersionsEntry,
  PickerModelRow,
  PickerSort,
  SearchResults,
  SortColumn,
} from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

import { LockedHint } from "./locked-hint";
import { ModelList } from "./model-list";
import { OldVersionsEntryButton } from "./old-versions-entry";
import { OldVersionsHeader } from "./old-versions-header";
import { SortHeader } from "./sort-header";
import { TypeTabs } from "./type-tabs";

type SharedViewProps = {
  isPhone: boolean;
  selectedId: string;
  isLocked: boolean;
  tab: ModelKind;
  sort: PickerSort;
  onSortByColumn: (column: SortColumn) => void;
  onResetSort: () => void;
  onSelect: (modelId: string) => void;
};

type AllViewProps = SharedViewProps & {
  rows: readonly PickerModelRow[];
  oldEntry: OldVersionsEntry | null;
  onTabChange: (tab: ModelKind) => void;
  onOpenOld: () => void;
};

type OldViewProps = SharedViewProps & {
  rows: readonly PickerModelRow[];
  onBack: () => void;
};

type SearchViewProps = Omit<SharedViewProps, "tab" | "sort"> & {
  results: SearchResults;
  query: string;
};

type MainListProps = {
  rows: readonly PickerModelRow[];
  listKey: string;
};

/** The phone's white body of a full-height screen. */
const PHONE_BODY_CLASS = "flex min-h-0 flex-1 flex-col bg-white";

function ListWithSortHeader(props: SharedViewProps & MainListProps) {
  const t = useTranslations("modelList.picker");
  // The legend explains the meters, which only text models have.
  const hasLegend = props.isPhone && props.tab === "text";

  return (
    <>
      {props.tab === "text" ? (
        <SortHeader
          isPhone={props.isPhone}
          onReset={props.onResetSort}
          onSortByColumn={props.onSortByColumn}
          sort={props.sort}
        />
      ) : null}
      {/* Keyed so a tab or view switch never animates the rows into place. */}
      <ModelList
        isPhone={props.isPhone}
        footer={
          hasLegend ? (
            <p className="mx-3 mt-3 mb-1 text-[13px] text-ink-3 leading-[1.45]">
              {t("legend")}
            </p>
          ) : null
        }
        key={props.listKey}
        onSelect={props.onSelect}
        query=""
        rows={props.rows}
        selectedId={props.selectedId}
      />
      {props.isLocked ? <LockedHint /> : null}
    </>
  );
}

export function PickerAllView(props: AllViewProps) {
  return (
    <>
      <div
        className={cn(
          "flex-none",
          props.isPhone ? "px-3.5 pb-3" : "px-3 pt-2.5 pb-1",
          // No sort header under the tabs: keep the list's divider off them.
          !props.isPhone && props.tab !== "text" && "pb-2"
        )}
      >
        <TypeTabs
          className={props.isPhone ? "bg-paper-3" : undefined}
          isPhone={props.isPhone}
          onChange={props.onTabChange}
          tab={props.tab}
        />
      </div>
      <div className={props.isPhone ? PHONE_BODY_CLASS : "contents"}>
        <ListWithSortHeader {...props} listKey={`${props.tab}-all`} />
      </div>
      {/* On the phone the entry sits in the panel's bottom block. */}
      {props.oldEntry && !props.isPhone ? (
        <OldVersionsEntryButton
          entry={props.oldEntry}
          isPhone={false}
          onOpen={props.onOpenOld}
        />
      ) : null}
    </>
  );
}

export function PickerOldView(props: OldViewProps) {
  const t = useTranslations("modelList.picker.old");

  return (
    <div className={props.isPhone ? PHONE_BODY_CLASS : "contents"}>
      {props.isPhone ? (
        <p className="flex-none px-5 pt-3 text-[14px] text-ink-3 leading-[1.45]">
          {t("captionPhone")}
        </p>
      ) : (
        <OldVersionsHeader onBack={props.onBack} />
      )}
      <ListWithSortHeader {...props} listKey={`${props.tab}-old`} />
    </div>
  );
}

export function PickerSearchView(props: SearchViewProps) {
  const t = useTranslations("modelList.picker.search");
  const count = props.results.current.length + props.results.old.length;

  return (
    <div className={props.isPhone ? PHONE_BODY_CLASS : "contents"}>
      {/* Visual only: the panel's one status element announces it. */}
      <p
        aria-hidden="true"
        className="flex-none px-5 pt-2 pb-2 text-[13px] text-ink-3"
      >
        {count === 0 ? "" : t("status", { count })}
      </p>
      <ModelList
        isPhone={props.isPhone}
        oldRows={props.results.old}
        onSelect={props.onSelect}
        query={props.query}
        rows={props.results.current}
        selectedId={props.selectedId}
      />
      {props.isLocked ? <LockedHint /> : null}
    </div>
  );
}
