import {
  type ChatTransport as AiChatTransport,
  DefaultChatTransport,
  type UIMessageChunk,
} from "ai";
import type { ChatMessage } from "@/lib/types";

const isModelIdChunk = (chunk: UIMessageChunk): boolean =>
  chunk.type === "data-modelId";

/** Transient parts never reach the message, so they need not wait. */
const isTransientChunk = (chunk: UIMessageChunk): boolean =>
  "transient" in chunk && chunk.transient === true;

/**
 * Puts `start` before the `data-modelId` part that the server sends ahead of
 * it. On a resumed stream `useChat` starts a new message when `start` brings
 * another id than the one it made up for the first part, and leaves the first
 * message on screen: an empty answer above the real one, which then has no
 * model either. A media turn has no `start`, so any other part ends the wait.
 */
export const createStartFirstTransform = (): TransformStream<
  UIMessageChunk,
  UIMessageChunk
> => {
  let heldChunks: UIMessageChunk[] = [];
  let isWaiting = true;

  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) {
      if (!isWaiting || isTransientChunk(chunk)) {
        controller.enqueue(chunk);
        return;
      }
      if (isModelIdChunk(chunk)) {
        heldChunks.push(chunk);
        return;
      }
      isWaiting = false;
      const ordered =
        chunk.type === "start"
          ? [chunk, ...heldChunks]
          : [...heldChunks, chunk];
      heldChunks = [];
      for (const next of ordered) {
        controller.enqueue(next);
      }
    },
    flush(controller) {
      for (const held of heldChunks) {
        controller.enqueue(held);
      }
    },
  });
};

/** The default transport, with a resumed stream that starts with `start`. */
export class ChatTransport extends DefaultChatTransport<ChatMessage> {
  async reconnectToStream(
    options: Parameters<AiChatTransport<ChatMessage>["reconnectToStream"]>[0]
  ): Promise<ReadableStream<UIMessageChunk> | null> {
    const stream = await super.reconnectToStream(options);
    return stream && stream.pipeThrough(createStartFirstTransform());
  }
}
