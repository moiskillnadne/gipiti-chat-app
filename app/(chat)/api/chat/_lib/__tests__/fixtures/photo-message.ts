import type { ChatMessage } from "@/lib/types";

export const SOURCE_IMAGE_URL =
  "https://store.public.blob.vercel-storage.com/source.png";

/** A user's message with these photos, in the order of the tiles. */
export const buildPhotoMessages = (...urls: string[]): ChatMessage[] => [
  {
    id: "message-1",
    role: "user",
    parts: urls.map((url) => ({ type: "file", mediaType: "image/png", url })),
  },
];
