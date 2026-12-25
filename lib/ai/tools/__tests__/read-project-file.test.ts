import { asSchema, type Tool } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  FILE_READ_LIMIT,
  FILE_READ_REFUSAL,
  readProjectFile,
} from "@/lib/ai/tools/read-project-file";
import type { SearchGate } from "@/lib/ai/tools/search-gate";
import { readProjectFileContent } from "@/server/modules/projects/file-text/read-project-file-content";

vi.mock(
  "@/server/modules/projects/file-text/read-project-file-content",
  () => ({ readProjectFileContent: vi.fn() })
);

type Execute = (input: {
  file: string;
  page?: number;
  query?: string;
}) => Promise<unknown>;

const PAGE = {
  fileName: "a.txt",
  fileNumber: 1,
  totalPages: 1,
  page: 1,
  content: "text",
};

const settle = vi.fn();
const reserveSearch = vi.fn<SearchGate["reserveSearch"]>();

const executeOf = (): Execute =>
  readProjectFile({
    userId: "u1",
    projectId: "p1",
    gate: { reserveSearch },
  }).execute as unknown as Execute;

beforeEach(() => {
  vi.resetAllMocks();
  reserveSearch.mockResolvedValue({ isAllowed: true, settle });
  vi.mocked(readProjectFileContent).mockResolvedValue(PAGE);
});

describe("readProjectFile", () => {
  it.each([
    [{ file: "1" }, 2667],
    [{ file: "1", query: "word" }, 1000],
  ])("asks the budget for %o with no fee", async (input, resultTokens) => {
    await executeOf()(input);

    expect(reserveSearch).toHaveBeenCalledExactlyOnceWith({
      feeUsd: 0,
      resultTokens,
    });
    expect(settle).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("reads only the turn's project of the turn's user", async () => {
    await expect(executeOf()({ file: "a.txt", page: 2 })).resolves.toEqual(
      PAGE
    );

    expect(readProjectFileContent).toHaveBeenCalledExactlyOnceWith({
      projectId: "p1",
      userId: "u1",
      file: "a.txt",
      page: 2,
      query: undefined,
    });
  });

  it("reads nothing when the budget refuses", async () => {
    reserveSearch.mockResolvedValue({ isAllowed: false });

    await expect(executeOf()({ file: "1" })).resolves.toEqual(
      FILE_READ_REFUSAL
    );

    expect(readProjectFileContent).not.toHaveBeenCalled();
  });

  it("allows five reads in a turn, parallel ones too", async () => {
    const execute = executeOf();

    const outputs = await Promise.all(
      Array.from({ length: 7 }, () => execute({ file: "1" }))
    );

    expect(readProjectFileContent).toHaveBeenCalledTimes(5);
    expect(outputs.filter((output) => output === FILE_READ_LIMIT)).toHaveLength(
      2
    );
  });

  it.each([
    ["an error result", () => Promise.resolve({ error: "no such file" })],
    ["a failure", () => Promise.reject(new Error("down"))],
  ])("leaves nothing to pay for after %s", async (_name, answer) => {
    vi.mocked(readProjectFileContent).mockImplementation(answer);

    await executeOf()({ file: "9" }).catch(() => "rejected");

    expect(settle).toHaveBeenCalledExactlyOnceWith(false);
  });
});

describe("the input of readProjectFile", () => {
  const schema = () =>
    asSchema(
      (readProjectFile({ userId: "u1", projectId: "p1" }) as Tool).inputSchema
    );

  it("tells the model that the file is required, as a string", async () => {
    await expect(schema().jsonSchema).toMatchObject({
      required: ["file"],
      properties: { file: { type: "string", maxLength: 256 } },
    });
  });

  it.each([
    [{ file: 3 }, true],
    [{ file: "a.txt" }, true],
    [{}, false],
    [{ file: null }, false],
    [{ file: "" }, false],
  ])("accepts %o: %s", async (input, isValid) => {
    const outcome = await schema().validate?.(input);

    expect(outcome?.success).toBe(isValid);
  });

  it("reads a number as the file's number", async () => {
    const outcome = await schema().validate?.({ file: 3 });

    expect(outcome).toMatchObject({ value: { file: "3" } });
  });
});
