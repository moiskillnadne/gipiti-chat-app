import { useSWRConfig } from "swr";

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

import { normalizeFactText } from "../model/fact-text";
import type { MemoryProjectId } from "../model/scope";
import { forgottenFacts, undoToast } from "./memory-stores";
import { useDescribeMemoryError } from "./use-describe-memory-error";

export type FactChange = { text: string; projectId: MemoryProjectId };

/** "gone": the fact was deleted meanwhile, there is nothing left to edit. */
export type SaveResult = "unchanged" | "saved" | "moved" | "gone";

/**
 * Every write of the open memory. A forget still waiting for its undo is sent
 * first, so that the server counts what the screen shows.
 */
export const useMemoryActions = (projectId: MemoryProjectId) => {
  const t = useTranslations("memory");
  const { mutate } = useSWRConfig();
  const describeError = useDescribeMemoryError();

  const refresh = async (): Promise<void> => {
    await Promise.all([
      mutate(getMemoryKey(projectId)),
      mutate(MEMORIES_SWR_KEY),
    ]);
  };

  /** A memory that is not on screen is read anew when it is opened. */
  const dropCached = (other: MemoryProjectId): void => {
    mutate(getMemoryKey(other), undefined, { revalidate: false });
  };

  const showError = (error: unknown): void => {
    toast({ type: "error", description: describeError(error) });
  };

  const forget = (factId: string): void => {
    forgottenFacts.hide(factId);
    undoToast.show({
      message: t("forgotten"),
      undo: () => forgottenFacts.restore(factId),
      commit: async () => {
        const outcome = await forgottenFacts.send(factId);
        if (outcome === "failed") {
          showError(new Error("The fact was not forgotten"));
        }
        await refresh();
      },
    });
  };

  const add = async (text: string): Promise<void> => {
    await undoToast.commit();
    await api.memory.facts.create({
      text,
      ...(projectId && { projectId }),
    });
    await refresh();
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
    try {
      await api.memory.facts.update({
        factId: fact.id,
        text,
        ...(isMoved && { projectId: change.projectId }),
      });
    } catch (error) {
      if (getApiErrorCode(error) !== "NOT_FOUND") {
        throw error;
      }
      if (getApiErrorReason(error) === "fact_not_found") {
        await refresh();
        return "gone";
      }
      // The chosen project is gone: the editor stays, with the list fresh.
      mutate(PROJECTS_SWR_KEY);
      throw error;
    }
    if (isMoved) {
      dropCached(change.projectId);
    }
    await refresh();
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
          dropCached(change.projectId);
          await refresh();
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
    await refresh();
  };

  const setEnabled = async (
    current: MemoryDto,
    isEnabled: boolean
  ): Promise<void> => {
    try {
      await mutate(
        getMemoryKey(projectId),
        api.memory.update({
          query: projectId ? { projectId } : {},
          body: { isEnabled },
        }),
        {
          optimisticData: { ...current, isEnabled },
          rollbackOnError: true,
          revalidate: false,
        }
      );
      await mutate(MEMORIES_SWR_KEY);
    } catch (error) {
      showError(error);
    }
  };

  return { forget, add, save, clear, setEnabled };
};

export type MemoryActions = ReturnType<typeof useMemoryActions>;
