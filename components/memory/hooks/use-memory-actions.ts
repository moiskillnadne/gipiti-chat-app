import { useSWRConfig } from "swr";

import { track } from "@/client/shared/analytics/analytics";
import { getApiErrorCode, getApiErrorReason } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  getMemoryKey,
  MEMORIES_SWR_KEY,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { MemoryDto, MemoryFactDto } from "@/client/shared/api/types";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";

import { FOCUS, fallbackFocus, focusSoon } from "../focus";
import { normalizeFactText } from "../model/fact-text";
import { toFactOrigin, toMemoryScope } from "../model/memory-analytics";
import type { MemoryProjectId } from "../model/scope";
import { forgottenFacts, undoToast } from "./memory-stores";
import { useDescribeMemoryError } from "./use-describe-memory-error";

export type FactChange = { text: string; projectId: MemoryProjectId };

/** "gone": the fact was deleted meanwhile, there is nothing left to edit. */
export type SaveResult = "unchanged" | "saved" | "moved" | "gone";

/**
 * Switches waiting for their answer. While one is, the memory is not read
 * again: the read would put its old value back for a moment.
 */
let switchesInFlight = 0;

/**
 * Every write of the open memory. A forget still waiting for its undo is sent
 * first, so that the server counts what the screen shows.
 */
export const useMemoryActions = (
  projectId: MemoryProjectId,
  shown: MemoryDto,
  onChanged: () => void
) => {
  const t = useTranslations("memory");
  const { mutate } = useSWRConfig();
  const describeError = useDescribeMemoryError();
  const scope = toMemoryScope(projectId);

  const refresh = async (hasWritten = true): Promise<void> => {
    await Promise.all([
      mutate(getMemoryKey(projectId)),
      mutate(MEMORIES_SWR_KEY),
    ]);
    // Not after a failed write: offline, a server refresh reloads the page.
    if (hasWritten) {
      onChanged();
    }
  };

  /**
   * Writes into the open memory's cache at once. The cache is empty while the
   * server's answer is what is shown, so the change then starts from that.
   */
  const writeCache = (change: (current: MemoryDto) => MemoryDto): void => {
    mutate<MemoryDto>(
      getMemoryKey(projectId),
      (current) => change(current ?? shown),
      { revalidate: false }
    );
  };

  /** A memory that is not on screen is read anew when it is opened. */
  const dropCached = (other: MemoryProjectId): void => {
    mutate(getMemoryKey(other), undefined, { revalidate: false });
  };

  const showError = (error: unknown): void => {
    toast({ type: "error", description: describeError(error) });
  };

  const forget = (factId: string): void => {
    // Read now: by the time of the delete the list may no longer hold it.
    const fact = shown.items.find(({ id }) => id === factId);
    forgottenFacts.hide(factId);
    undoToast.show({
      message: t("forgotten"),
      undo: () => {
        forgottenFacts.restore(factId);
        focusSoon(FOCUS.fact(factId), fallbackFocus());
      },
      commit: async () => {
        const outcome = await forgottenFacts.send(factId);
        if (outcome.status === "failed") {
          showError(outcome.error);
        }
        if (outcome.status === "done" && fact) {
          track("memory_fact_forgotten", {
            scope,
            origin: toFactOrigin(fact.origin),
          });
        }
        await refresh(outcome.status !== "failed");
      },
    });
  };

  const create = async (
    text: string,
    target: MemoryProjectId
  ): Promise<void> => {
    await undoToast.commit();
    await api.memory.facts.create({
      text,
      ...(target && { projectId: target }),
    });
  };

  const add = async (text: string): Promise<void> => {
    await create(text, projectId);
    track("memory_fact_added", { scope });
    await refresh();
  };

  /** A fact that left the memory while it was edited is written anew. */
  const addAgain = async ({
    text,
    projectId: target,
  }: FactChange): Promise<SaveResult> => {
    await create(text, target);
    if (target !== projectId) {
      dropCached(target);
    }
    refresh();

    return "saved";
  };

  /** Shows the answer at once, before the memory is read again. */
  const putIntoCache = (saved: MemoryFactDto, isMoved: boolean): void => {
    writeCache((current) => ({
      ...current,
      items: isMoved
        ? current.items.filter(({ id }) => id !== saved.id)
        : current.items.map((item) => (item.id === saved.id ? saved : item)),
    }));
  };

  const save = async (
    fact: MemoryFactDto,
    change: FactChange
  ): Promise<SaveResult> => {
    const isMoved = change.projectId !== projectId;
    const text = normalizeFactText(change.text);
    if (!isMoved && text === fact.text) {
      return "unchanged";
    }
    await undoToast.commit();
    let saved: MemoryFactDto;
    try {
      saved = await api.memory.facts.update({
        factId: fact.id,
        text,
        ...(isMoved && { projectId: change.projectId }),
      });
    } catch (error) {
      if (getApiErrorCode(error) !== "NOT_FOUND") {
        throw error;
      }
      if (getApiErrorReason(error) === "fact_not_found") {
        refresh(false);
        return "gone";
      }
      // The chosen project is gone: the editor stays, with the list fresh.
      mutate(PROJECTS_SWR_KEY);
      throw error;
    }
    if (isMoved) {
      dropCached(change.projectId);
    }
    track("memory_fact_edited", { scope, isMoved });
    putIntoCache(saved, isMoved);
    refresh();
    if (!isMoved) {
      return "saved";
    }
    undoToast.show({
      message: t(change.projectId ? "movedToProject" : "movedToAccount"),
      undo: async () => {
        try {
          await api.memory.facts.update({
            factId: fact.id,
            text: fact.text,
            projectId,
          });
          // Either of the two may be the one on screen by now.
          await Promise.all([
            refresh(),
            mutate(getMemoryKey(change.projectId)),
          ]);
          focusSoon(FOCUS.fact(fact.id), fallbackFocus());
        } catch (error) {
          showError(error);
        }
      },
    });
    return "moved";
  };

  const clear = async (): Promise<void> => {
    await undoToast.commit();
    await api.memory.clearFacts({
      query: { confirm: "true", ...(projectId && { projectId }) },
    });
    track("memory_cleared", { scope });
    await refresh();
  };

  /**
   * Only the switched field is written into the cache: the answer to the PATCH
   * may be older than the facts already there.
   */
  const switchSetting = async (
    field: "isEnabled" | "isChatSearchEnabled",
    isOn: boolean,
    send: () => Promise<unknown>
  ): Promise<void> => {
    const show = (value: boolean): void =>
      writeCache((current) => ({ ...current, [field]: value }));
    let hasWritten = true;
    show(isOn);
    switchesInFlight += 1;
    try {
      await send();
    } catch (error) {
      hasWritten = false;
      show(!isOn);
      showError(error);
    }
    switchesInFlight -= 1;
    if (switchesInFlight === 0) {
      await refresh(hasWritten);
    } else if (hasWritten) {
      onChanged();
    }
  };

  const setEnabled = (isEnabled: boolean): Promise<void> =>
    switchSetting("isEnabled", isEnabled, async () => {
      await api.memory.update({
        query: projectId ? { projectId } : {},
        body: { isEnabled },
      });
      track("memory_switched", { scope, isEnabled });
    });

  /** One setting of the account: the request names no project. */
  const setChatSearchEnabled = (isChatSearchEnabled: boolean): Promise<void> =>
    switchSetting("isChatSearchEnabled", isChatSearchEnabled, () =>
      api.memory.update({ query: {}, body: { isChatSearchEnabled } })
    );

  return {
    forget,
    add,
    addAgain,
    save,
    clear,
    setEnabled,
    setChatSearchEnabled,
  };
};

export type MemoryActions = ReturnType<typeof useMemoryActions>;
