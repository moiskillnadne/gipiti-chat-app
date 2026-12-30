import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@/lib/types";
import {
  type ChatImage,
  labelUserPhotos,
  listChatImages,
  selectImageModeSources,
  selectSourceImages,
} from "../chat-images";

type Part = ChatMessage["parts"][number];

const urlOf = (name: string): string => `https://blob.test/${name}.png`;

const photo = (url: string): Part => ({
  type: "file",
  mediaType: "image/png",
  url,
});

const drawn = (id: string): Part =>
  ({
    type: "tool-generateImage",
    toolCallId: id,
    state: "output-available",
    input: { prompt: "p", modelId: "m" },
    output: { id, imageUrl: urlOf(id), content: "ok" },
  }) as Part;

const mediaImage = (url: string): Part =>
  ({
    type: "data-mediaGeneration",
    data: { status: "done", mediaType: "image", url },
  }) as Part;

const message = (
  role: "user" | "assistant",
  ...parts: Part[]
): ChatMessage => ({
  id: `${role}-${parts.length}`,
  role,
  parts,
});

const text: Part = { type: "text", text: "hello" };

const namesOf = (images: { name: string | null }[]): (string | null)[] =>
  images.map(({ name }) => name);

const photos = (count: number, isOfLastUserMessage = true): ChatImage[] =>
  Array.from({ length: count }, (_value, index) => ({
    name: `photo-${index + 1}`,
    url: urlOf(`${index + 1}`),
    isOfLastUserMessage,
  }));

describe("listChatImages", () => {
  it("numbers the photos over the whole chat and names drawn pictures by id", () => {
    const images = listChatImages([
      message("user", photo(urlOf("a")), text),
      message("assistant", drawn("gen-1"), mediaImage(urlOf("old"))),
      message("user", photo(urlOf("b")), photo(urlOf("c"))),
    ]);

    expect(images).toEqual([
      { name: "photo-1", url: urlOf("a"), isOfLastUserMessage: false },
      { name: "gen-1", url: urlOf("gen-1"), isOfLastUserMessage: false },
      { name: null, url: urlOf("old"), isOfLastUserMessage: false },
      { name: "photo-2", url: urlOf("b"), isOfLastUserMessage: true },
      { name: "photo-3", url: urlOf("c"), isOfLastUserMessage: true },
    ]);
  });

  it("leaves out an unparsable URL but keeps its number taken", () => {
    const images = listChatImages([
      message("user", photo("not a url"), photo(urlOf("b"))),
    ]);

    expect(namesOf(images)).toEqual(["photo-2"]);
  });

  it("ignores documents and pictures that are not ready", () => {
    const images = listChatImages([
      message("user", {
        type: "file",
        mediaType: "application/pdf",
        url: urlOf("doc"),
      }),
      message("assistant", {
        type: "tool-generateImage",
        toolCallId: "call",
        state: "input-available",
        input: { prompt: "p", modelId: "m" },
      } as Part),
    ]);

    expect(images).toEqual([]);
  });
});

describe("labelUserPhotos", () => {
  it("puts a label before each photo of a user, with the numbers of the list", () => {
    const labelled = labelUserPhotos([
      message("user", photo("not a url"), photo(urlOf("a"))),
      message("assistant", drawn("gen-1")),
      message("user", text, photo(urlOf("b"))),
    ]);

    expect(labelled[0].parts).toEqual([
      photo("not a url"),
      { type: "text", text: "[photo-2]" },
      photo(urlOf("a")),
    ]);
    expect(labelled[1].parts).toEqual([drawn("gen-1")]);
    expect(labelled[2].parts).toEqual([
      text,
      { type: "text", text: "[photo-3]" },
      photo(urlOf("b")),
    ]);
  });

  it("does not change its input", () => {
    const messages = [message("user", photo(urlOf("a")))];
    const before = structuredClone(messages);

    labelUserPhotos(messages);

    expect(messages).toEqual(before);
  });

  it("returns the same array and messages when there is nothing to label", () => {
    const messages = [
      message("user", text),
      message("assistant", drawn("gen-1")),
    ];

    expect(labelUserPhotos(messages)).toBe(messages);
    const withPhoto = [...messages, message("user", photo(urlOf("a")))];
    const labelled = labelUserPhotos(withPhoto);
    expect(labelled[0]).toBe(messages[0]);
    expect(labelled[1]).toBe(messages[1]);
  });
});

describe("selectSourceImages", () => {
  it("takes the named pictures in the order given, without duplicates", () => {
    const selection = selectSourceImages({
      chatImages: photos(3),
      imageRefs: ["photo-3", "[photo-1]", "photo-3"],
    });

    expect(selection).toEqual({
      kind: "edit",
      images: [
        { name: "photo-3", url: urlOf("3") },
        { name: "photo-1", url: urlOf("1") },
      ],
      leftOutCount: 0,
      pickedBy: "refs",
    });
  });

  it("uses the first 4 named pictures and counts the rest", () => {
    const selection = selectSourceImages({
      chatImages: photos(6),
      imageRefs: photos(6).map(({ name }) => name as string),
    });

    expect(selection).toMatchObject({ leftOutCount: 2 });
    expect(selection.kind === "edit" && namesOf(selection.images)).toEqual([
      "photo-1",
      "photo-2",
      "photo-3",
      "photo-4",
    ]);
  });

  it("finds a picture made earlier in the turn", () => {
    const selection = selectSourceImages({
      chatImages: photos(1),
      turnImages: [{ name: "gen-9", url: urlOf("gen-9") }],
      imageRefs: ["gen-9"],
    });

    expect(selection).toMatchObject({
      images: [{ name: "gen-9", url: urlOf("gen-9") }],
    });
  });

  it("refuses the call when any name is unknown", () => {
    const selection = selectSourceImages({
      chatImages: photos(2),
      imageRefs: ["photo-1", "photo-7"],
      editPreviousImage: true,
    });

    expect(selection).toEqual({
      kind: "unknownRefs",
      unknownRefs: ["photo-7"],
      validNames: ["photo-1", "photo-2"],
    });
  });

  it("takes the photos of the last user message when nothing is named", () => {
    const chatImages = [
      ...photos(5),
      { name: "gen-1", url: urlOf("g"), isOfLastUserMessage: false },
    ];

    const selection = selectSourceImages({
      chatImages,
      imageRefs: [],
      editPreviousImage: true,
    });

    expect(selection).toMatchObject({
      pickedBy: "lastMessage",
      leftOutCount: 1,
    });
    expect(selection.kind === "edit" && selection.images).toHaveLength(4);
  });

  it("asks for names when the turn has drawn and the call names nothing", () => {
    const selection = selectSourceImages({
      chatImages: photos(2),
      turnImages: [{ name: "gen-9", url: urlOf("gen-9") }],
      editPreviousImage: true,
    });

    expect(selection).toEqual({
      kind: "refsRequired",
      validNames: ["photo-1", "photo-2", "gen-9"],
    });
  });

  it("takes the latest picture when the last user message has none", () => {
    const selection = selectSourceImages({
      chatImages: photos(2, false),
      editPreviousImage: true,
    });

    expect(selection).toEqual({
      kind: "edit",
      images: [
        { name: "photo-2", url: urlOf("2"), isOfLastUserMessage: false },
      ],
      leftOutCount: 0,
      pickedBy: "latest",
    });
  });

  it("draws anew without names and without editPreviousImage", () => {
    expect(selectSourceImages({ chatImages: photos(2) })).toEqual({
      kind: "new",
    });
  });

  it("draws anew for an edit of a chat with no picture", () => {
    expect(
      selectSourceImages({ chatImages: [], editPreviousImage: true })
    ).toEqual({ kind: "new" });
  });
});

describe("selectImageModeSources", () => {
  const fivePhotos = ["a", "b", "c", "d", "e"].map((name) =>
    photo(urlOf(name))
  );
  const urls = (...names: string[]): string[] => names.map(urlOf);

  it.each([
    { limit: 4, expected: urls("a", "b", "c", "d") },
    { limit: 1, expected: urls("e") },
    { limit: 0, expected: [] },
  ])(
    "takes the photos of the last message up to $limit",
    ({ limit, expected }) => {
      const messages = [message("user", ...fivePhotos)];

      expect(selectImageModeSources(messages, limit)).toEqual(expected);
    }
  );

  it("leaves the pictures of earlier messages out when the last one has photos", () => {
    const messages = [
      message("user", photo(urlOf("old"))),
      message("assistant", mediaImage(urlOf("result"))),
      message("user", photo(urlOf("a")), photo(urlOf("b"))),
    ];

    expect(selectImageModeSources(messages, 4)).toEqual(urls("a", "b"));
  });

  it("takes the latest picture of the chat when the last message has none", () => {
    const messages = [
      message("user", photo(urlOf("a")), photo(urlOf("b"))),
      message("assistant", mediaImage(urlOf("result"))),
      message("user"),
    ];

    expect(selectImageModeSources(messages, 4)).toEqual(urls("result"));
  });

  it("skips a photo whose address cannot be parsed", () => {
    const messages = [message("user", photo("not a url"), photo(urlOf("a")))];

    expect(selectImageModeSources(messages, 4)).toEqual(urls("a"));
  });

  it("returns nothing in a chat without pictures", () => {
    expect(selectImageModeSources([message("user")], 4)).toEqual([]);
  });
});
