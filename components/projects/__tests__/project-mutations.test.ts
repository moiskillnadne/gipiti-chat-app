import { describe, expect, it, vi } from "vitest";
import type { ProjectDto } from "@/client/shared/api/types";
import { chooseFocusTarget } from "@/components/projects/model/focus-target";
import { createKeyedQueue } from "@/components/projects/model/keyed-queue";
import {
  createProjectMutations,
  type ListName,
} from "@/components/projects/model/project-mutations";

const buildProject = (id: string): ProjectDto =>
  ({
    id,
    name: id,
    description: null,
    swatch: null,
    pinned: false,
    isArchived: false,
  }) as ProjectDto;

type Deferred = {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
};

const defer = (): Deferred => {
  let resolve: Deferred["resolve"] = () => {
    // Replaced below.
  };
  let reject: Deferred["reject"] = () => {
    // Replaced below.
  };
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
};

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

const setUp = () => {
  const lists: Record<ListName, ProjectDto[] | undefined> = {
    active: [buildProject("first")],
    archived: [],
  };
  const selection = { id: "first" as string | null };
  const ports = {
    change: vi.fn(
      (
        list: ListName,
        update: (projects?: ProjectDto[]) => ProjectDto[] | undefined
      ) => {
        lists[list] = update(lists[list]);
        // The composer drops a selected project that left the active list.
        if (!lists.active?.some((item) => item.id === selection.id)) {
          selection.id = null;
        }

        return Promise.resolve();
      }
    ),
    revalidate: vi.fn(),
    update: vi.fn((): Promise<void> => Promise.resolve()),
    remove: vi.fn((): Promise<void> => Promise.resolve()),
    getSelectedId: () => selection.id,
    select: vi.fn((id: string) => {
      selection.id = id;
    }),
  };

  return { lists, selection, ports, mutations: createProjectMutations(ports) };
};

describe("createKeyedQueue", () => {
  it("runs the tasks of one key one after another, also after a failure", async () => {
    const queue = createKeyedQueue();
    const first = defer();
    const second = vi.fn(() => Promise.resolve("second"));

    const failed = queue.run("a", "one", () => first.promise);
    const next = queue.run("a", "two", second);
    await flush();
    expect(second).not.toHaveBeenCalled();
    first.reject(new Error("no"));

    await expect(failed).rejects.toThrow("no");
    await expect(next).resolves.toBe("second");
    expect(queue.isIdle()).toBe(true);
  });

  it("does not run the same intent twice while it waits", async () => {
    const queue = createKeyedQueue();
    const task = vi.fn(() => Promise.resolve(1));
    const onAccept = vi.fn();

    await Promise.all([
      queue.run("a", "pin", task, onAccept),
      queue.run("a", "pin", task, onAccept),
    ]);

    expect(task).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledTimes(1);
  });
});

describe("createProjectMutations", () => {
  it("shows a second change at once and sends it after the first", async () => {
    const { lists, ports, mutations } = setUp();
    const first = defer();
    ports.update.mockReturnValueOnce(first.promise);
    const [project] = lists.active ?? [];

    const pin = mutations.setPinned(project, true);
    const rename = mutations.saveDetails(project, {
      name: "new",
      description: null,
      swatch: "sw1",
    });
    await flush();

    expect(lists.active?.[0]).toMatchObject({ pinned: true, name: "new" });
    expect(ports.update).toHaveBeenCalledTimes(1);
    first.resolve();
    await expect(pin).resolves.toEqual({ isDone: true });
    await expect(rename).resolves.toEqual({ isDone: true });
    expect(ports.update).toHaveBeenCalledTimes(2);
    expect(ports.revalidate).toHaveBeenCalled();
  });

  it("takes a refused rename back and reports the error", async () => {
    const { lists, ports, mutations } = setUp();
    const error = new Error("refused");
    ports.update.mockRejectedValueOnce(error);
    const [project] = lists.active ?? [];

    const result = await mutations.saveDetails(project, {
      name: "new",
      description: null,
      swatch: "sw2",
    });

    expect(result).toEqual({ isDone: false, error });
    expect(lists.active?.[0]).toMatchObject({ name: "first", swatch: null });
  });

  it("gives the composer its project back when an archive is refused", async () => {
    const { lists, selection, ports, mutations } = setUp();
    ports.update.mockRejectedValueOnce(new Error("refused"));
    const [project] = lists.active ?? [];

    await mutations.setArchived(project, true);

    expect(lists.active).toEqual([project]);
    expect(lists.archived).toEqual([]);
    expect(selection.id).toBe("first");
  });

  it("leaves the composer unselected after an archive that worked", async () => {
    const { lists, selection, ports, mutations } = setUp();
    const [project] = lists.active ?? [];

    await mutations.setArchived(project, true);

    expect(lists.archived?.[0]).toMatchObject({ isArchived: true });
    expect(selection.id).toBeNull();
    expect(ports.select).not.toHaveBeenCalled();
  });

  it("reads the lists again after a failed delete that others waited on", async () => {
    const { lists, ports, mutations } = setUp();
    const first = defer();
    ports.update.mockReturnValueOnce(first.promise);
    ports.remove.mockRejectedValueOnce(new Error("refused"));
    const [project] = lists.active ?? [];

    const pin = mutations.setPinned(project, true);
    const removal = mutations.remove(project);
    first.resolve();
    await pin;
    const result = await removal;

    expect(result.isDone).toBe(false);
    expect(lists.active).toHaveLength(1);
    expect(ports.revalidate).toHaveBeenCalled();
  });
});

describe("chooseFocusTarget", () => {
  const element = (isShown: boolean) => ({
    focus: vi.fn(),
    getClientRects: () => (isShown ? [{}] : []),
  });

  it("takes the row's button where the row is", () => {
    const button = element(true);

    expect(chooseFocusTarget([button], [element(true)])).toBe(button);
  });

  it("takes the heading on screen when the row is gone", () => {
    const shown = element(true);

    expect(chooseFocusTarget([], [element(false), shown])).toBe(shown);
  });
});
