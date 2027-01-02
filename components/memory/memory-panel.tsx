"use client";

import { Brain, Folder } from "lucide-react";
import { useRef, useState } from "react";

import { SettingsGroup } from "@/app/account/_components/settings-group";
import { SettingsRow } from "@/app/account/_components/settings-row";
import type {
  MemoryDto,
  MemoryFactDto,
  ProjectDto,
} from "@/client/shared/api/types";
import { useIsNarrow } from "@/components/projects/hooks/use-is-narrow";
import { useTranslations } from "@/lib/i18n/translate";

import { AddFactForm } from "./add-fact-form";
import { ChatSearchRow } from "./chat-search-row";
import { ClearMemoryDialog } from "./clear-memory-dialog";
import { EmptyMemory } from "./empty-memory";
import { InlineFactEditor, SheetFactEditor } from "./fact-editor";
import { FactList } from "./fact-list";
import { FOCUS, fallbackFocus, focusSoon } from "./focus";
import { undoToast } from "./hooks/memory-stores";
import {
  type FactChange,
  type SaveResult,
  useMemoryActions,
} from "./hooks/use-memory-actions";
import { MemorySwitch } from "./memory-switch";
import {
  getMemoryHref,
  MEMORY_PROJECTS_HREF,
  type MemoryProjectId,
} from "./model/scope";

type MemoryPanelProps = {
  projectId: MemoryProjectId;
  memory: MemoryDto;
  /** Without the facts that are being forgotten. */
  facts: MemoryFactDto[];
  /** Where a fact may be moved to. */
  projects: ProjectDto[];
  accountFactCount: number;
  /** How many projects have a memory. */
  projectCount: number;
  now: Date;
  /** Called after every write of the memory. */
  onChanged: () => void;
};

type Edited = { fact: MemoryFactDto; index: number; isGone: boolean };

export function MemoryPanel({
  projectId,
  memory,
  facts,
  projects,
  accountFactCount,
  projectCount,
  now,
  onChanged,
}: MemoryPanelProps) {
  const t = useTranslations("memory");
  const actions = useMemoryActions(projectId, memory, onChanged);
  const isNarrow = useIsNarrow();
  // The fact as the editor was opened on it, kept if it leaves the memory.
  const [edited, setEdited] = useState<Edited | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const [isSwitchingSearch, setIsSwitchingSearch] = useState(false);
  const [isClearOpen, setIsClearOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const editedRef = useRef<string | null>(null);
  editedRef.current = edited?.fact.id ?? null;
  const isGone = Boolean(
    edited &&
      (edited.isGone || !memory.items.some(({ id }) => id === edited.fact.id))
  );
  // The editor stays where the row was, also when the row is gone.
  const listed =
    edited && isGone && !facts.some(({ id }) => id === edited.fact.id)
      ? facts.toSpliced(edited.index, 0, edited.fact)
      : facts;

  /** Closes the editor if it is still this fact's; says whether it was. */
  const closeEditorOf = (factId: string): boolean => {
    if (editedRef.current !== factId) {
      return false;
    }
    setEdited(null);
    return true;
  };

  const forget = (factId: string, isByKeyboard: boolean): void => {
    const index = facts.findIndex(({ id }) => id === factId);
    const neighbour = facts[index + 1] ?? facts[index - 1];
    closeEditorOf(factId);
    actions.forget(factId);
    focusSoon(
      isByKeyboard ? FOCUS.undo : null,
      neighbour ? FOCUS.fact(neighbour.id) : null,
      fallbackFocus()
    );
  };

  const editorProps = (fact: MemoryFactDto) => ({
    fact,
    projectId,
    projects,
    now,
    isGone,
    onSave: (change: FactChange) =>
      isGone ? actions.addAgain(change) : actions.save(fact, change),
    onSaved: (result: SaveResult) => {
      if (result === "gone") {
        setEdited((current) => current && { ...current, isGone: true });
        return;
      }
      if (closeEditorOf(fact.id)) {
        focusSoon(
          result === "moved" ? FOCUS.undo : FOCUS.fact(fact.id),
          fallbackFocus()
        );
      }
    },
    onCancel: () => {
      closeEditorOf(fact.id);
      focusSoon(FOCUS.fact(fact.id), fallbackFocus());
    },
    onForget: (isByKeyboard: boolean) => forget(fact.id, isByKeyboard),
  });

  const toggle = async (isOn: boolean): Promise<void> => {
    setIsSwitching(true);
    await actions.setEnabled(isOn);
    setIsSwitching(false);
  };

  const toggleSearch = async (isOn: boolean): Promise<void> => {
    setIsSwitchingSearch(true);
    await actions.setChatSearchEnabled(isOn);
    setIsSwitchingSearch(false);
  };

  const clear = async (): Promise<void> => {
    await actions.clear();
    setEdited(null);
    setIsClearOpen(false);
    // The button that opened the dialog has left with the facts.
    returnFocusRef.current = null;
    focusSoon(fallbackFocus());
  };

  return (
    <>
      {/* The note belongs to the card, closer to it than the next block. */}
      <div className="flex flex-col gap-2">
        <SettingsGroup>
          <MemorySwitch
            isOn={memory.isEnabled}
            isPending={isSwitching}
            isProject={projectId !== null}
            onChange={toggle}
          />
          {memory.isChatSearchEnabled === undefined ? null : (
            <ChatSearchRow
              isOn={memory.isChatSearchEnabled}
              isPending={isSwitchingSearch}
              isProject={projectId !== null}
              onChange={toggleSearch}
            />
          )}
          {projectId === null && projectCount > 0 ? (
            <SettingsRow
              action={{ href: MEMORY_PROJECTS_HREF }}
              icon={<Folder />}
              label={t("projectsTitle")}
              value={t("projectCount", { count: projectCount })}
            />
          ) : null}
          {projectId && accountFactCount > 0 ? (
            <SettingsRow
              action={{ href: getMemoryHref(null) }}
              icon={<Brain />}
              label={t("alsoAccount", {
                facts: t("factCount", { count: accountFactCount }),
              })}
            />
          ) : null}
        </SettingsGroup>
        {projectId === null && memory.isChatSearchEnabled !== undefined ? (
          <p className="px-4 text-[13px] text-ink-3 leading-[1.45]">
            {t("chatSearchNote")}
          </p>
        ) : null}
      </div>
      <AddFactForm
        factCount={facts.length}
        limit={memory.limit}
        onAdd={actions.add}
      />
      {listed.length === 0 ? (
        <EmptyMemory
          isEnabled={memory.isEnabled}
          isProject={projectId !== null}
        />
      ) : (
        <FactList
          count={facts.length}
          facts={listed}
          now={now}
          onClear={(button) => {
            returnFocusRef.current = button;
            setIsClearOpen(true);
          }}
          onEdit={(factId, button) => {
            const index = facts.findIndex(({ id }) => id === factId);
            undoToast.commit();
            returnFocusRef.current = button;
            setEdited({ fact: facts[index], index, isGone: false });
          }}
          onForget={forget}
          renderEditor={(fact) =>
            fact.id === edited?.fact.id && isNarrow === false ? (
              <InlineFactEditor {...editorProps(edited.fact)} />
            ) : null
          }
        />
      )}
      {edited && isNarrow ? (
        <SheetFactEditor
          {...editorProps(edited.fact)}
          key={edited.fact.id}
          returnFocusRef={returnFocusRef}
        />
      ) : null}
      {isClearOpen ? (
        <ClearMemoryDialog
          factCount={facts.length}
          isNarrow={isNarrow === true}
          isProject={projectId !== null}
          onClose={() => setIsClearOpen(false)}
          onConfirm={clear}
          returnFocusRef={returnFocusRef}
        />
      ) : null}
    </>
  );
}
