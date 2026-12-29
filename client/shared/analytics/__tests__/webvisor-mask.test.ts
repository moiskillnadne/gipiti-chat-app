import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startWebvisorMask } from "@/client/shared/analytics/webvisor-mask";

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

type Observer = {
  report: (removedNodes: FakeNode[]) => void;
  isObserving: boolean;
};

const observers: Observer[] = [];
const created: FakeElement[] = [];

class FakeMutationObserver {
  private readonly observer: Observer;

  constructor(callback: (mutations: { removedNodes: FakeNode[] }[]) => void) {
    this.observer = {
      report: (removedNodes) => callback([{ removedNodes }]),
      isObserving: false,
    };
    observers.push(this.observer);
  }

  observe(): void {
    this.observer.isObserving = true;
  }

  disconnect(): void {
    this.observer.isObserving = false;
  }
}

const createDocument = () => {
  const body = createElement();
  const listeners = new Map<Listener, boolean>();
  const preload = { remove: vi.fn() };
  const querySelectorAll = vi.fn(() => [preload]);
  const targetDocument = {
    querySelectorAll,
    body,
    defaultView: {
      addEventListener: (_type: string, listener: Listener, capture: boolean) =>
        listeners.set(listener, capture),
      removeEventListener: (_type: string, listener: Listener) =>
        listeners.delete(listener),
    },
    createElement: () => {
      const element = createElement();
      created.push(element);
      return element;
    },
  };

  return {
    body: targetDocument.body,
    listeners,
    preload,
    querySelectorAll,
    start: () => startWebvisorMask(targetDocument as unknown as Document),
  };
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
  it("masks the body until it is stopped", () => {
    const page = createDocument();

    const stop = page.start();
    const whileStarted = [...page.body.classes];
    stop();

    expect(whileStarted).toEqual(["ym-hide-content"]);
    expect([...page.body.classes]).toEqual([]);
  });

  it("masks again after a stop, as React's StrictMode does", () => {
    const page = createDocument();

    page.start()();
    page.start();
    vi.runAllTimers();

    expect([...page.body.classes]).toEqual(["ym-hide-content"]);
    expect(observers.map(({ isObserving }) => isObserving)).toEqual([
      false,
      true,
    ]);
    expect(page.listeners.size).toBe(1);
  });

  it("removes the preloads of pictures, whose addresses Metrika would send", () => {
    const page = createDocument();

    page.start();

    expect(page.querySelectorAll).toHaveBeenCalledWith(
      'link[rel="preload"][as="image"]'
    );
    expect(page.preload.remove).toHaveBeenCalledOnce();
  });

  it("masks an element that left the page", () => {
    const page = createDocument();
    const element = createElement();
    page.start();

    observers[0].report([element]);

    expect([...element.classes]).toEqual(["ym-hide-content"]);
  });

  it("moves a removed text into a masked element", () => {
    const page = createDocument();
    const text = createText();
    page.start();

    observers[0].report([text]);

    expect(created).toHaveLength(1);
    expect(created[0].className).toBe("ym-hide-content");
    expect(created[0].children).toEqual([text]);
  });

  it("leaves a moved node as it is", () => {
    const page = createDocument();
    const element = Object.assign(createElement(), { isConnected: true });
    const text = Object.assign(createText(), { isConnected: true });
    page.start();

    observers[0].report([element, text]);

    expect([...element.classes]).toEqual([]);
    expect(created).toEqual([]);
  });

  it("stops Metrika from sending a clicked link, before its own listener", () => {
    const page = createDocument();
    const link = createElement();
    const closest = vi.fn(() => link);
    page.start();

    const [[listener, isCapture]] = [...page.listeners];
    listener({ target: { closest } });

    expect(isCapture).toBe(true);
    expect(closest).toHaveBeenCalledWith("a, area");
    expect([...link.classes]).toEqual(["ym-disable-tracklink"]);
  });

  it("keeps watching until the chat has left the page", () => {
    const page = createDocument();
    const stop = page.start();
    const removed = createElement();

    stop();
    observers[0].report([removed]);
    const isObservingAtCleanup = observers[0].isObserving;
    vi.runAllTimers();

    expect([...removed.classes]).toEqual(["ym-hide-content"]);
    expect(isObservingAtCleanup).toBe(true);
    expect(observers[0].isObserving).toBe(false);
    expect(page.listeners.size).toBe(0);
  });
});
