import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { MemoryFactDto } from "@/client/shared/api/types";
import { AddFactForm } from "@/components/memory/add-fact-form";
import {
  InlineFactEditor,
  SheetFactEditor,
} from "@/components/memory/fact-editor";
import { FactRow } from "@/components/memory/fact-row";

// The sheet is a portal, which static markup leaves out.
vi.mock("@/components/ui/bottom-sheet/bottom-sheet", () => ({
  BottomSheet: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/ui/bottom-sheet/sheet-header", () => ({
  SheetHeader: () => null,
}));

const fact: MemoryFactDto = {
  id: "fact-1",
  text: "Secret fact",
  kind: "fact",
  origin: "user",
  sourceChat: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const editorProps = {
  fact,
  projectId: null,
  projects: [],
  now: new Date("2026-01-02T00:00:00Z"),
  isGone: false,
  onSave: vi.fn(),
  onSaved: vi.fn(),
  onCancel: vi.fn(),
  onForget: vi.fn(),
};

/** The class list of the outermost element, or of the first `tag`. */
const readClasses = (markup: string, tag = "[a-z]+"): string[] =>
  new RegExp(`<${tag}\\b[^>]*?\\sclass="([^"]*)"`)
    .exec(markup)?.[1]
    .split(" ") ?? [];

describe("what Webvisor may record of the memory", () => {
  it.each([
    [
      "the fact row",
      createElement(FactRow, {
        fact,
        now: editorProps.now,
        onEdit: vi.fn(),
        onForget: vi.fn(),
      }),
    ],
    ["the inline editor", createElement(InlineFactEditor, editorProps)],
    [
      "the sheet editor",
      createElement(SheetFactEditor, {
        ...editorProps,
        returnFocusRef: { current: null },
      }),
    ],
    [
      "the add form",
      createElement(AddFactForm, { factCount: 0, limit: 40, onAdd: vi.fn() }),
    ],
  ])("hides %s with everything in it", (_name, element) => {
    const markup = renderToStaticMarkup(element);

    expect(readClasses(markup)).toContain("ym-hide-content");
  });

  it("records no keystrokes in the fact's fields", () => {
    const editor = renderToStaticMarkup(
      createElement(InlineFactEditor, editorProps)
    );
    const form = renderToStaticMarkup(
      createElement(AddFactForm, { factCount: 0, limit: 40, onAdd: vi.fn() })
    );

    expect(readClasses(editor, "textarea")).toContain("ym-disable-keys");
    expect(readClasses(form, "input")).toContain("ym-disable-keys");
  });
});
