import { describe, expect, it } from "vitest";
import { createModelLock, reduceModelLock } from "../model-lock";

const FREE = createModelLock(null);
const BOUND = createModelLock("some-model");

describe("createModelLock", () => {
  it("starts free and unconfirmed without a bound model", () => {
    expect(FREE).toEqual({ isLocked: false, isConfirmed: false });
  });

  it("starts locked and confirmed with a bound model", () => {
    expect(BOUND).toEqual({ isLocked: true, isConfirmed: true });
  });
});

describe("reduceModelLock", () => {
  it("locks a free chat when a request goes out, without confirming it", () => {
    expect(reduceModelLock(FREE, { type: "send_prepared" })).toEqual({
      isLocked: true,
      isConfirmed: false,
    });
  });

  it("frees a chat whose first send was taken back", () => {
    const sent = reduceModelLock(FREE, { type: "send_prepared" });

    const undone = reduceModelLock(sent, {
      type: "send_undone",
      isChatEmptyAgain: true,
    });

    expect(undone).toEqual(FREE);
  });

  it("keeps a chat locked when a send is taken back but messages remain", () => {
    const sent = reduceModelLock(FREE, { type: "send_prepared" });

    const undone = reduceModelLock(sent, {
      type: "send_undone",
      isChatEmptyAgain: false,
    });

    expect(undone.isLocked).toBe(true);
  });

  it("never frees a chat the server named a model for", () => {
    const adopted = reduceModelLock(FREE, { type: "model_adopted" });

    const undone = reduceModelLock(adopted, {
      type: "send_undone",
      isChatEmptyAgain: true,
    });

    expect(undone).toEqual({ isLocked: true, isConfirmed: true });
  });

  it("never frees a chat that was bound when it loaded", () => {
    expect(
      reduceModelLock(BOUND, { type: "send_undone", isChatEmptyAgain: true })
    ).toEqual(BOUND);
  });

  it("locks and confirms on an adopted model, from either state", () => {
    const expected = { isLocked: true, isConfirmed: true };

    expect(reduceModelLock(FREE, { type: "model_adopted" })).toEqual(expected);
    expect(
      reduceModelLock(reduceModelLock(FREE, { type: "send_prepared" }), {
        type: "model_adopted",
      })
    ).toEqual(expected);
  });

  it("keeps the same state object when a send is prepared in a locked chat", () => {
    expect(reduceModelLock(BOUND, { type: "send_prepared" })).toBe(BOUND);
  });
});
