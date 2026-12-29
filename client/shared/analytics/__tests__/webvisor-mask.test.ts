import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  installWebvisorGuard,
  startWebvisorMask,
} from "@/client/shared/analytics/webvisor-mask";

type FakeNode = {
  nodeType: number;
  isConnected: boolean;
  parentNode: FakeElement | null;
};

type FakeElement = FakeNode & {
  className: string;
  classes: Set<string>;
  children: FakeNode[];
  classList: {
    add: (name: string) => void;
    remove: (name: string) => void;
    contains: (name: string) => boolean;
  };
  append: (child: FakeNode) => void;
};

const createElement = (): FakeElement => {
  const classes = new Set<string>();
  const element: FakeElement = {
    nodeType: 1,
    isConnected: false,
    parentNode: null,
    className: "",
    classes,
    children: [],
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
    append: (child) => {
      child.parentNode = element;
      element.children.push(child);
    },
  };
  return element;
};

const createText = (): FakeNode => ({
  nodeType: 3,
  isConnected: false,
  parentNode: null,
});

type Listener = (event: { target: unknown }) => void;

type Mutation = { removedNodes: FakeNode[] };

const observers: ((removedNodes: FakeNode[]) => void)[] = [];
const created: FakeElement[] = [];

class FakeMutationObserver {
  private readonly callback: (mutations: Mutation[]) => void;

  constructor(callback: (mutations: Mutation[]) => void) {
    this.callback = callback;
  }

  observe(): void {
    observers.push((removedNodes) => this.callback([{ removedNodes }]));
  }
}

const createDocument = () => {
  const body = createElement();
  const listeners = new Map<Listener, boolean>();
  const preload = { remove: vi.fn() };
  const querySelectorAll = vi.fn(() => [preload]);
  const fakeDocument = {
    querySelectorAll,
    body,
    defaultView: {
      addEventListener: (_type: string, listener: Listener, capture: boolean) =>
        listeners.set(listener, capture),
    },
    createElement: () => {
      const element = createElement();
      created.push(element);
      return element;
    },
  };
  const targetDocument = fakeDocument as unknown as Document;

  return {
    body,
    listeners,
    preload,
    querySelectorAll,
    install: () => installWebvisorGuard(targetDocument),
    start: () => startWebvisorMask(targetDocument),
  };
};

/** A page with the guard installed, as the counter leaves it. */
const createGuardedDocument = () => {
  const page = createDocument();
  page.install();
  return page;
};

const clickLink = (page: ReturnType<typeof createDocument>) => {
  const link = createElement();
  const closest = vi.fn(() => link);
  const [[listener, isCapture]] = [...page.listeners];
  listener({ target: { closest } });
  return { link, closest, isCapture };
};

beforeEach(() => {
  observers.length = 0;
  created.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("MutationObserver", FakeMutationObserver);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("startWebvisorMask", () => {
  it("masks the body until a moment after it is stopped", () => {
    const page = createDocument();

    const stop = page.start();
    stop();
    const atCleanup = [...page.body.classes];
    vi.runAllTimers();

    expect(atCleanup).toEqual(["ym-hide-content"]);
    expect([...page.body.classes]).toEqual([]);
  });

  it("stays masked after start, stop, start", () => {
    const page = createDocument();

    page.start()();
    page.start();
    vi.runAllTimers();

    expect([...page.body.classes]).toEqual(["ym-hide-content"]);
  });

  it("removes the preloads of pictures, whose addresses Metrika would send", () => {
    const page = createDocument();

    page.start();

    expect(page.querySelectorAll).toHaveBeenCalledWith(
      'link[rel="preload"][as="image"]'
    );
    expect(page.preload.remove).toHaveBeenCalledOnce();
  });
});

describe("installWebvisorGuard", () => {
  it("is installed once for a page", () => {
    const page = createGuardedDocument();

    page.install();

    expect(observers).toHaveLength(1);
    expect(page.listeners.size).toBe(1);
  });

  it("does nothing while the page is not masked", () => {
    const page = createGuardedDocument();
    const element = createElement();
    const text = createText();

    observers[0]([element, text]);
    const { link } = clickLink(page);

    expect([...element.classes]).toEqual([]);
    expect(created).toEqual([]);
    expect([...link.classes]).toEqual([]);
  });

  it("masks an element that left the page", () => {
    const page = createGuardedDocument();
    const element = createElement();
    page.start();

    observers[0]([element]);

    expect([...element.classes]).toEqual(["ym-hide-content"]);
  });

  it("moves a removed text into a masked element", () => {
    const page = createGuardedDocument();
    const text = createText();
    page.start();

    observers[0]([text]);

    expect(created).toHaveLength(1);
    expect(created[0].className).toBe("ym-hide-content");
    expect(created[0].children).toEqual([text]);
  });

  it("leaves a moved node as it is", () => {
    const page = createGuardedDocument();
    const element = Object.assign(createElement(), { isConnected: true });
    const text = Object.assign(createText(), { isConnected: true });
    page.start();

    observers[0]([element, text]);

    expect([...element.classes]).toEqual([]);
    expect(created).toEqual([]);
  });

  it("masks what React removes after the chat's cleanup has run", () => {
    const page = createGuardedDocument();
    const removed = createElement();

    page.start()();
    observers[0]([removed]);

    expect([...removed.classes]).toEqual(["ym-hide-content"]);
  });

  it("stops Metrika from sending a clicked link", () => {
    const page = createGuardedDocument();
    page.start();

    const { link, closest, isCapture } = clickLink(page);

    expect(isCapture).toBe(true);
    expect(closest).toHaveBeenCalledWith("a, area");
    expect([...link.classes]).toEqual(["ym-disable-tracklink"]);
  });
});
