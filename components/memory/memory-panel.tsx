"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import type {
  MemoryDto,
  MemoryFactDto,
  ProjectDto,
} from "@/client/shared/api/types";
import { useIsNarrow } from "@/components/projects/hooks/use-is-narrow";
import { useTranslations } from "@/lib/i18n/translate";

import { AddFactForm } from "./add-fact-form";
import { ClearMemoryDialog } from "./clear-memory-dialog";
import { EmptyMemory } from "./empty-memory";
import { InlineFactEditor, SheetFactEditor } from "./fact-editor";
import { FactList } from "./fact-list";
import { FOCUS, focusSoon } from "./focus";
import { undoToast } from "./hooks/memory-stores";
import { useMemoryActions } from "./hooks/use-memory-actions";
import { MemorySwitch } from "./memory-switch";
import { getMemoryHref, type MemoryProjectId } from "./model/scope";

type MemoryPanelProps = {
  projectId: MemoryProjectId;
  memory: MemoryDto;
  /** Without the facts that are being forgotten. */
  facts: MemoryFactDto[];
  /** Where a fact may be moved to. */
  projects: ProjectDto[];
  accountFactCount: number;
  now: Date;
};

export function MemoryPanel({
  projectId,
  memory,
  facts,
  projects,
  accountFactCount,
  now,
}: MemoryPanelProps) {
  const t = useTranslations("memory");
  const actions = useMemoryActions(projectId);
  const isNarrow = useIsNarrow();
  const [editedId, setEditedId] = useState<string | null>(null);
  const [isClearOpen, setIsClearOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const editedFact = facts.find(({ id }) => id === editedId);

  const closeEditor = (): void => {
    const factId = editedId;
    setEditedId(null);
    if (factId) {
      focusSoon(FOCUS.fact(factId));
    }
  };

  const forget = (factId: string, isByKeyboard: boolean): void => {
    const index = facts.findIndex(({ id }) => id === factId);
    const neighbour = facts[index + 1] ?? facts[index - 1];
    setEditedId(null);
    actions.forget(factId);
    focusSoon(
      isByKeyboard ? FOCUS.undo : null,
      neighbour ? FOCUS.fact(neighbour.id) : null,
      FOCUS.addField
    );
  };

  const editorProps = (fact: MemoryFactDto) => ({
    fact,
    projectId,
    projects,
    now,
    onSave: (change: Parameters<typeof actions.save>[1]) =>
      actions.save(fact, change),
    onSaved: (result: Awaited<ReturnType<typeof actions.save>>) => {
      setEditedId(null);
      focusSoon(
        result === "moved" ? FOCUS.undo : FOCUS.fact(fact.id),
        FOCUS.addField
      );
    },
    onCancel: closeEditor,
    onForget: (isByKeyboard: boolean) => forget(fact.id, isByKeyboard),
  });

  const clear = async (): Promise<void> => {
    await actions.clear();
    setIsClearOpen(false);
    // The button that opened the dialog has left with the facts.
    returnFocusRef.current = null;
    focusSoon(FOCUS.addField);
  };

  return (
    <>
      <MemorySwitch
        isOn={memory.isEnabled}
        isProject={projectId !== null}
        onChange={(isOn) => actions.setEnabled(memory, isOn)}
      />
      {projectId && accountFactCount > 0 ? (
        <Link
          className="flex min-h-12 items-center gap-3 rounded-[14px] bg-paper-2 px-3.5 py-2 text-ink-2 text-sm hover:bg-paper-3"
          href={getMemoryHref(null)}
        >
          <span className="flex-1">
            {t("alsoAccount", {
              facts: t("factCount", { count: accountFactCount }),
            })}
          </span>
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      ) : null}
      {/* One field: under the switch on a desktop, pinned at the bottom on a phone. */}
      <AddFactForm
        className="max-md:-mx-1 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:order-last max-md:mt-auto max-md:bg-paper max-md:pt-2 max-md:pb-[max(1.375rem,env(safe-area-inset-bottom))]"
        factCount={facts.length}
        limit={memory.limit}
        onAdd={actions.add}
      />
      {facts.length === 0 ? (
        <EmptyMemory
          isEnabled={memory.isEnabled}
          isProject={projectId !== null}
        />
      ) : (
        <FactList
          facts={facts}
          now={now}
          onClear={(button) => {
            returnFocusRef.current = button;
            setIsClearOpen(true);
          }}
          onEdit={(factId, button) => {
            undoToast.commit();
            returnFocusRef.current = button;
            setEditedId(factId);
          }}
          onForget={forget}
          renderEditor={(fact) =>
            fact.id === editedId && isNarrow === false ? (
              <InlineFactEditor {...editorProps(fact)} />
            ) : null
          }
        />
      )}
      {editedFact && isNarrow ? (
        <SheetFactEditor
          {...editorProps(editedFact)}
          key={editedFact.id}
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
