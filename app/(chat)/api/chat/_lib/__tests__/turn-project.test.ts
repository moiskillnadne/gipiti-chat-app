import { describe, expect, it } from "vitest";

import {
  acceptTurnProject,
  pickTurnProject,
  type TurnProjectCandidate,
  type TurnProjectSource,
} from "@/app/(chat)/api/chat/_lib/turn-project";

const USER_ID = "user-1";

type PickCase = {
  name: string;
  existingChat: { projectId: string | null } | null;
  projectId?: string;
  selectedProjectId?: string;
  expected: TurnProjectCandidate | null;
};

const pickCases: PickCase[] = [
  {
    name: "a new chat with projectId",
    existingChat: null,
    projectId: "p-new",
    expected: { projectId: "p-new", source: "new_chat" },
  },
  {
    name: "a new chat with both fields",
    existingChat: null,
    projectId: "p-new",
    selectedProjectId: "p-selected",
    expected: { projectId: "p-new", source: "new_chat" },
  },
  {
    name: "a new chat with only selectedProjectId",
    existingChat: null,
    selectedProjectId: "p-selected",
    expected: { projectId: "p-selected", source: "selected" },
  },
  {
    name: "a new chat with neither",
    existingChat: null,
    expected: null,
  },
  {
    name: "a bound chat that names other projects",
    existingChat: { projectId: "p-bound" },
    projectId: "p-new",
    selectedProjectId: "p-selected",
    expected: { projectId: "p-bound", source: "bound" },
  },
  {
    name: "a bound chat that names nothing",
    existingChat: { projectId: "p-bound" },
    expected: { projectId: "p-bound", source: "bound" },
  },
  {
    name: "an old chat with only selectedProjectId",
    existingChat: { projectId: null },
    selectedProjectId: "p-selected",
    expected: { projectId: "p-selected", source: "selected" },
  },
  {
    name: "an old chat with projectId",
    existingChat: { projectId: null },
    projectId: "p-new",
    expected: null,
  },
  {
    name: "an old chat with both fields",
    existingChat: { projectId: null },
    projectId: "p-new",
    selectedProjectId: "p-selected",
    expected: { projectId: "p-selected", source: "selected" },
  },
];

type AcceptCase = {
  source: TurnProjectSource;
  owner: string;
  isArchived: boolean;
  isAccepted: boolean;
};

const acceptCases: AcceptCase[] = [
  { source: "new_chat", owner: USER_ID, isArchived: false, isAccepted: true },
  { source: "new_chat", owner: USER_ID, isArchived: true, isAccepted: false },
  { source: "new_chat", owner: "user-2", isArchived: false, isAccepted: false },
  { source: "bound", owner: USER_ID, isArchived: false, isAccepted: true },
  { source: "bound", owner: USER_ID, isArchived: true, isAccepted: true },
  { source: "bound", owner: "user-2", isArchived: false, isAccepted: false },
  { source: "selected", owner: USER_ID, isArchived: false, isAccepted: true },
  { source: "selected", owner: USER_ID, isArchived: true, isAccepted: true },
  { source: "selected", owner: "user-2", isArchived: false, isAccepted: false },
];

describe("pickTurnProject", () => {
  it.each(pickCases)("$name", ({ expected, ...input }) => {
    const candidate = pickTurnProject({
      existingChat: input.existingChat,
      projectId: input.projectId,
      selectedProjectId: input.selectedProjectId,
    });

    expect(candidate).toEqual(expected);
  });
});

describe("acceptTurnProject", () => {
  it.each(acceptCases)(
    "$source project of $owner, archived: $isArchived, accepted: $isAccepted",
    ({ source, owner, isArchived, isAccepted }) => {
      const project = {
        userId: owner,
        archivedAt: isArchived ? new Date("2026-12-01T00:00:00Z") : null,
      };

      const accepted = acceptTurnProject({ project, source, userId: USER_ID });

      expect(accepted).toBe(isAccepted ? project : null);
    }
  );

  it("refuses a project that does not exist", () => {
    const accepted = acceptTurnProject({
      project: undefined,
      source: "bound",
      userId: USER_ID,
    });

    expect(accepted).toBeNull();
  });
});
