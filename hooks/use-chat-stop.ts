"use client";

import { useCallback, useEffect, useRef } from "react";
import { fetchWithErrorHandlers, generateUUID } from "@/lib/utils";

// Upper bound for waiting on an in-flight stop request before the next send.
const PENDING_STOP_TIMEOUT_MS = 3000;

type FetchFn = typeof fetchWithErrorHandlers;

type UseChatStopOptions = {
  /** The fetch the chat requests go through; defaults to the error-handling one. */
  baseFetch?: FetchFn;
  chatId: string;
  stop: () => Promise<void>;
};

const resolveMethod = (input: RequestInfo | URL, init?: RequestInit): string =>
  (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();

/**
 * Stop handling for chat turns (text answers and image/video generation).
 *
 * `useChat().stop()` only aborts the POST fetch. A resumed stream (GET
 * reconnect) is fetched without a signal and keeps going, and the server
 * producer is not told to abort. This hook:
 *  - tells the server to abort the turn (`POST /api/chat/:id/stop`), naming
 *    it by its `turnId`. Every chat POST gets a fresh one (`beginTurn`), so a
 *    stop can never hit another send even when regenerate/edit re-send the
 *    same user message. A resumed stream did not make the POST: the server
 *    streams its turn id (`rememberTurn`),
 *  - stops the client,
 *  - aborts the resumed read through a controller injected by the fetch wrapper.
 */
export function useChatStop({
  chatId,
  stop,
  baseFetch = fetchWithErrorHandlers,
}: UseChatStopOptions) {
  const chatIdRef = useRef(chatId);
  const stopRef = useRef(stop);
  const turnIdRef = useRef<string | undefined>(undefined);
  const pendingStopRef = useRef<Promise<unknown> | null>(null);
  const resumeControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    chatIdRef.current = chatId;
    stopRef.current = stop;
  }, [chatId, stop]);

  /** A new chat POST starts: mint the id of its turn. */
  const beginTurn = useCallback(() => {
    const turnId = generateUUID();
    turnIdRef.current = turnId;
    return turnId;
  }, []);

  /** The turn id announced by the server in the stream (resumed streams). */
  const rememberTurn = useCallback((turnId: string) => {
    turnIdRef.current = turnId;
  }, []);

  /** Breaks the read of a resumed stream (a GET the SDK made for a reconnect). */
  const abortResumedRead = useCallback(() => {
    resumeControllerRef.current?.abort();
    resumeControllerRef.current = null;
  }, []);

  /** A turn id is known: Stop can name the turn to the server. */
  const hasTurnId = useCallback(
    (): boolean => turnIdRef.current !== undefined,
    []
  );

  const handleStop = useCallback(() => {
    // No id yet means no turn was started or announced on this client (a
    // resumed stream whose first part has not arrived): nothing to name.
    const turnId = turnIdRef.current;

    if (turnId) {
      const request: Promise<unknown> = fetch(
        `/api/chat/${chatIdRef.current}/stop`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ turnId }),
          keepalive: true,
        }
      )
        .catch(() => {
          // Best effort: the client has stopped regardless of the server reply.
        })
        .finally(() => {
          if (pendingStopRef.current === request) {
            pendingStopRef.current = null;
          }
        });
      pendingStopRef.current = request;
    }

    stopRef.current().catch(() => {
      // stop() only aborts local fetches; nothing to recover from.
    });

    abortResumedRead();
  }, [abortResumedRead]);

  const waitForPendingStop = useCallback(async () => {
    const pending = pendingStopRef.current;
    if (!pending) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, PENDING_STOP_TIMEOUT_MS);
    });
    await Promise.race([pending, timeout]);
    clearTimeout(timer);
  }, []);

  // A GET without a signal is the SDK's stream reconnect: give it one so
  // that `handleStop` can break the read.
  const fetchWithResumeAbort = useCallback<FetchFn>(
    (input, init) => {
      if (resolveMethod(input, init) !== "GET" || init?.signal) {
        return baseFetch(input, init);
      }
      const controller = new AbortController();
      resumeControllerRef.current = controller;
      return baseFetch(input, {
        ...init,
        signal: controller.signal,
      });
    },
    [baseFetch]
  );

  return {
    handleStop,
    waitForPendingStop,
    fetchWithResumeAbort,
    abortResumedRead,
    hasTurnId,
    beginTurn,
    rememberTurn,
  };
}
