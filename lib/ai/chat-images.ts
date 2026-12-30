/**
 * The pictures of a chat: as the chat model can name them, for the in-chat
 * `generateImage` tool, and as an image model gets them in image mode. A user's
 * photo is `photo-N`, counted over the whole chat; a generated picture is named
 * by the `id` of its tool result.
 */

import type { ChatMessage } from "@/lib/types";

export const MAX_SOURCE_IMAGES = 4;

const IMAGE_MEDIA_TYPE_PREFIX = "image/";
const USER_PHOTO_PREFIX = "photo-";
// The model may copy a label with its brackets.
const REF_BRACKETS_PATTERN = /^\[|\]$/g;

type ChatMessagePart = ChatMessage["parts"][number];

export type ChatImage = {
  /** Null: the model cannot name it; it can only be the latest picture. */
  name: string | null;
  url: string;
  isOfLastUserMessage: boolean;
};

export type NamedImage = { name: string; url: string };

export type ImagePickSource = "refs" | "lastMessage" | "latest";

export type ImageSelection =
  | { kind: "new" }
  | {
      kind: "edit";
      images: Pick<ChatImage, "name" | "url">[];
      leftOutCount: number;
      pickedBy: ImagePickSource;
    }
  | { kind: "unknownRefs"; unknownRefs: string[]; validNames: string[] }
  | { kind: "refsRequired"; validNames: string[] };

type SelectSourceImagesInput = {
  chatImages: ChatImage[];
  /** Made earlier in this turn: can be named, never picked without a name. */
  turnImages?: NamedImage[];
  imageRefs?: string[];
  editPreviousImage?: boolean;
};

const isUserPhoto = (part: ChatMessagePart): boolean =>
  part.type === "file" &&
  Boolean(part.mediaType?.startsWith(IMAGE_MEDIA_TYPE_PREFIX));

/** The picture a part holds, whatever its URL; `name` is set by the caller. */
const readImagePart = (
  part: ChatMessagePart
): { url: string; name: string | null } | null => {
  if (part.type === "file" && isUserPhoto(part)) {
    return { url: part.url, name: null };
  }
  if (
    part.type === "tool-generateImage" &&
    part.state === "output-available" &&
    part.output?.imageUrl
  ) {
    return { url: part.output.imageUrl, name: part.output.id || null };
  }
  if (
    part.type === "data-mediaGeneration" &&
    part.data.status === "done" &&
    part.data.mediaType === "image" &&
    part.data.url
  ) {
    return { url: part.data.url, name: null };
  }
  return null;
};

/**
 * Every picture of the conversation, oldest first. A picture whose URL cannot
 * be parsed is left out, but a user's photo keeps its number all the same, so
 * the names agree with the labels of `labelUserPhotos`.
 */
export const listChatImages = (messages: ChatMessage[]): ChatImage[] => {
  const lastUserMessage = messages.findLast(({ role }) => role === "user");
  const images: ChatImage[] = [];
  let photoCount = 0;

  for (const message of messages) {
    for (const part of message.parts) {
      const image = readImagePart(part);
      if (!image) {
        continue;
      }
      if (message.role === "user" && isUserPhoto(part)) {
        photoCount += 1;
        image.name = `${USER_PHOTO_PREFIX}${photoCount}`;
      }
      if (URL.canParse(image.url)) {
        images.push({
          ...image,
          isOfLastUserMessage: message === lastUserMessage,
        });
      }
    }
  }

  return images;
};

/**
 * The messages as the model should see them: `[photo-N]` right before each
 * photo of a user. The stored messages are not changed.
 */
export const labelUserPhotos = (messages: ChatMessage[]): ChatMessage[] => {
  let photoCount = 0;

  const labelled = messages.map((message) => {
    if (message.role !== "user" || !message.parts.some(isUserPhoto)) {
      return message;
    }
    const parts = message.parts.flatMap((part): ChatMessagePart[] => {
      if (part.type !== "file" || !isUserPhoto(part)) {
        return [part];
      }
      photoCount += 1;
      // Such a part is dropped later: its label would name the next photo.
      if (!URL.canParse(part.url)) {
        return [part];
      }
      return [
        { type: "text", text: `[${USER_PHOTO_PREFIX}${photoCount}]` },
        part,
      ];
    });
    return { ...message, parts };
  });

  return photoCount === 0 ? messages : labelled;
};

const takeFirst = (
  images: Pick<ChatImage, "name" | "url">[],
  pickedBy: ImagePickSource
): ImageSelection => ({
  kind: "edit",
  images: images.slice(0, MAX_SOURCE_IMAGES),
  leftOutCount: Math.max(images.length - MAX_SOURCE_IMAGES, 0),
  pickedBy,
});

const mapUrlsByName = (
  chatImages: ChatImage[],
  turnImages: NamedImage[]
): Map<string, string> =>
  new Map(
    [...chatImages, ...turnImages].flatMap(({ name, url }) =>
      name ? [[name, url] as const] : []
    )
  );

const selectByRefs = (
  imageRefs: string[],
  chatImages: ChatImage[],
  turnImages: NamedImage[]
): ImageSelection => {
  const urlByName = mapUrlsByName(chatImages, turnImages);
  const refs = [
    ...new Set(
      imageRefs.map((ref) => ref.trim().replace(REF_BRACKETS_PATTERN, ""))
    ),
  ];
  const unknownRefs = refs.filter((ref) => !urlByName.has(ref));
  if (unknownRefs.length > 0) {
    return {
      kind: "unknownRefs",
      unknownRefs,
      validNames: [...urlByName.keys()],
    };
  }
  return takeFirst(
    refs.map((name) => ({ name, url: urlByName.get(name) as string })),
    "refs"
  );
};

/**
 * Which pictures a `generateImage` call works from. Named pictures win; without
 * names an edit takes the photos of the user's last message, or else the latest
 * picture of the chat. Once this turn has drawn something, an edit must name its
 * pictures: with several variants a guess would be wrong.
 */
export const selectSourceImages = ({
  chatImages,
  turnImages = [],
  imageRefs,
  editPreviousImage,
}: SelectSourceImagesInput): ImageSelection => {
  if (imageRefs && imageRefs.length > 0) {
    return selectByRefs(imageRefs, chatImages, turnImages);
  }
  if (!editPreviousImage) {
    return { kind: "new" };
  }
  if (turnImages.length > 0) {
    return {
      kind: "refsRequired",
      validNames: [...mapUrlsByName(chatImages, turnImages).keys()],
    };
  }
  const lastMessageImages = chatImages.filter(
    (image) => image.isOfLastUserMessage
  );
  if (lastMessageImages.length > 0) {
    return takeFirst(lastMessageImages, "lastMessage");
  }
  const latestImage = chatImages.at(-1);
  return latestImage ? takeFirst([latestImage], "latest") : { kind: "new" };
};

/**
 * The pictures a direct image model gets (image mode), in the order the user
 * sees them on the tiles: the photos of the last message, or else the latest
 * picture of the chat. A model that takes one gets the last photo.
 */
export const selectImageModeSources = (
  messages: ChatMessage[],
  maxImages: number
): string[] => {
  if (maxImages <= 0) {
    return [];
  }
  const chatImages = listChatImages(messages);
  const photos = chatImages.filter((image) => image.isOfLastUserMessage);
  if (photos.length === 0) {
    return chatImages.slice(-1).map((image) => image.url);
  }
  const taken = maxImages === 1 ? photos.slice(-1) : photos.slice(0, maxImages);
  return taken.map((image) => image.url);
};
