import { afterEach, describe, expect, it, vi } from "vitest";
import { whenPageActivated } from "@/client/shared/analytics/prerender";

const stubDocument = (isPrerendering: boolean) => {
  const target = new EventTarget();
  const documentStub = Object.assign(target, {
    prerendering: isPrerendering,
  });
  vi.stubGlobal("document", documentStub);

  return documentStub;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("whenPageActivated", () => {
  it("runs at once on a page that is shown", () => {
    // Arrange
    stubDocument(false);
    const task = vi.fn();

    // Act
    whenPageActivated(task);

    // Assert
    expect(task).toHaveBeenCalledOnce();
  });

  it("waits for the activation of a prerendered page", () => {
    // Arrange
    const documentStub = stubDocument(true);
    const task = vi.fn();
    whenPageActivated(task);
    expect(task).not.toHaveBeenCalled();

    // Act
    documentStub.dispatchEvent(new Event("prerenderingchange"));
    documentStub.dispatchEvent(new Event("prerenderingchange"));

    // Assert
    expect(task).toHaveBeenCalledOnce();
  });

  it("can be cancelled", () => {
    // Arrange
    const documentStub = stubDocument(true);
    const task = vi.fn();
    const cancel = whenPageActivated(task);

    // Act
    cancel();
    documentStub.dispatchEvent(new Event("prerenderingchange"));

    // Assert
    expect(task).not.toHaveBeenCalled();
  });
});
