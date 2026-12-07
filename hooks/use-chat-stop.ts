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
 * `useChat().stop()` aborts the POST and a resumed read (GET reconnect) as
 * well, and waits for them to end. It does not tell the server to abort the
 * turn. This hook:
 *  - tells the server to abort the turn (`POST /api/chat/:id/stop`), naming
 *    it by its `turnId`. Every chat POST gets a fresh one (`beginTurn`), so a
 *    stop can never hit another send even when regenerate/edit re-send the
 *    same user message. A resumed stream did not make the POST: the server
 *    streams its turn id (`rememberTurn`),
 *  - stops the client,
 *  - aborts a resumed read that reached the fetch without a signal, through a
 *    controller injected by the fetch wrapper.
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

  /** Breaks the read of a resumed stream made through the fallback controller. */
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

  // The installed SDK always passes its own signal to a reconnect GET
  // (`Chat` hands `abortController.signal` to the transport, which forwards
  // it), so the controller made here is only a fallback for a GET that arrives
  // without a signal and is not expected to be used. It lets `handleStop`
  // break such a read.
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
