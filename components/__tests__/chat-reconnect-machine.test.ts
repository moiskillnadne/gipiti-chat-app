import { describe, expect, it } from "vitest";
import type { ReconnectSource } from "../chat-reconnect";
import {
  getBackoffMs,
  getWaitMs,
  INITIAL_LOOP_STATE,
  type LoopEvent,
  type LoopPhase,
  type LoopState,
  NOT_STORED_GRACE_MS,
  transition,
} from "../chat-reconnect-machine";
import type { ProbeResult } from "../chat-turn-state";

const stateAt = (
  phase: LoopPhase,
  overrides: Partial<LoopState> = {}
): LoopState => ({
  phase,
  source: "lost_turn",
  failures: 0,
  hasSeenReplay: false,
  startedAtMs: 0,
  ...overrides,
});

const answerState = (
  state: "finished" | "pending" | "abandoned" | "not_stored" | "outdated"
): ProbeResult => ({ kind: "state", state, appended: [] });

const finishOf = (effects: ReturnType<typeof transition>["effects"]) =>
  effects.find((effect) => effect.type === "finish");

describe("the backoff", () => {
  it("steps 1, 2, 4, 8 s and then holds at 15 s", () => {
    expect([0, 1, 2, 3, 4, 5, 50].map(getBackoffMs)).toEqual([
      1000, 2000, 4000, 8000, 15_000, 15_000, 15_000,
    ]);
  });

  it("starts each source differently", () => {
    expect(getWaitMs("lost_turn", 0)).toBe(1000);
    expect(getWaitMs("mount", 0)).toBe(0);
    expect(getWaitMs("send_check", 0)).toBe(1500);
  });

  it("follows the same steps after a failure for every source", () => {
    expect([1, 2, 3, 4, 5].map((n) => getWaitMs("lost_turn", n))).toEqual([
      2000, 4000, 8000, 15_000, 15_000,
    ]);
    expect([1, 2, 3, 4, 5].map((n) => getWaitMs("mount", n))).toEqual([
      1000, 2000, 4000, 8000, 15_000,
    ]);
    expect(getWaitMs("send_check", 1)).toBe(1000);
  });
});

describe("start", () => {
  it.each(["lost_turn", "mount", "send_check"] as const)(
    "waits the first backoff of %s and arms the deadline",
    (source) => {
      const step = transition(INITIAL_LOOP_STATE, {
        type: "start",
        source,
        startedAtMs: 0,
        hasAnchor: true,
      });
      expect(step.state).toEqual({
        phase: "waiting",
        source,
        failures: 0,
        hasSeenReplay: false,
        startedAtMs: 0,
      });
      expect(step.effects).toEqual([
        { type: "arm_deadline" },
        { type: "wait", ms: getWaitMs(source, 0) },
      ]);
    }
  );

  it("starts again after a loop is done, and ignores a start while one runs", () => {
    expect(
      transition(stateAt("done"), {
        type: "start",
        source: "mount",
        startedAtMs: 0,
        hasAnchor: true,
      }).state.phase
    ).toBe("waiting");
    const running = stateAt("probing");
    expect(
      transition(running, {
        type: "start",
        source: "mount",
        startedAtMs: 0,
        hasAnchor: true,
      })
    ).toEqual({
      state: running,
      effects: [],
    });
  });
});

describe("waiting and offline", () => {
  it("probes when the wait ends online", () => {
    expect(
      transition(stateAt("waiting"), { type: "wait_elapsed", isOnline: true })
    ).toEqual({ state: stateAt("probing"), effects: [{ type: "probe" }] });
  });

  it("does not ask while offline: it waits for the online event", () => {
    expect(
      transition(stateAt("waiting"), { type: "wait_elapsed", isOnline: false })
    ).toEqual({
      state: stateAt("offline"),
      effects: [{ type: "wait_online" }],
    });
  });

  it("asks at once when the connection comes back", () => {
    expect(transition(stateAt("offline"), { type: "online" })).toEqual({
      state: stateAt("probing"),
      effects: [{ type: "probe" }],
    });
  });
});

describe("a probe result", () => {
  const probing = stateAt("probing");
  const result = (probeResult: ProbeResult) =>
    transition(probing, {
      type: "probe_result",
      nowMs: 0,
      result: probeResult,
    });

  it("ends with the answer on a finished state", () => {
    const step = result(answerState("finished"));
    expect(step.state.phase).toBe("done");
    expect(finishOf(step.effects)).toMatchObject({
      outcome: "answered_finished",
    });
  });

  it("keeps asking while the turn may still be running (pending)", () => {
    const step = result(answerState("pending"));
    expect(step.state).toMatchObject({ phase: "waiting", failures: 1 });
    expect(step.effects).toEqual([{ type: "wait", ms: 2000 }]);
  });

  it("counts a failed probe like pending, with no limit on the count", () => {
    let state: LoopState = probing;
    for (let round = 1; round <= 40; round += 1) {
      const step = transition(
        { ...state, phase: "probing" },
        { type: "probe_result", nowMs: 0, result: { kind: "failed" } }
      );
      expect(step.state.phase).toBe("waiting");
      state = step.state;
    }
    expect(state.failures).toBe(40);
    expect(getWaitMs("lost_turn", state.failures)).toBe(15_000);
  });

  it("resumes into a live replay and remembers it was seen", () => {
    const step = result({ kind: "live" });
    expect(step.state).toMatchObject({
      phase: "replaying",
      hasSeenReplay: true,
    });
    expect(step.effects).toEqual([{ type: "replay" }]);
  });

  it.each(["lost_turn", "mount"] as const)(
    "offers the retry when %s is abandoned or not stored",
    (source) => {
      for (const state of ["abandoned", "not_stored"] as const) {
        const step = transition(stateAt("probing", { source }), {
          type: "probe_result",
          nowMs: 0,
          result: answerState(state),
        });
        expect(finishOf(step.effects)).toMatchObject({ outcome: "abandoned" });
      }
    }
  );

  it("tells a send check apart: not stored takes the send back, abandoned offers the retry", () => {
    const check = stateAt("probing", { source: "send_check" });
    const notStored = transition(check, {
      type: "probe_result",
      nowMs: NOT_STORED_GRACE_MS,
      result: answerState("not_stored"),
    });
    expect(finishOf(notStored.effects)).toMatchObject({
      outcome: "send_not_stored",
    });
    const abandoned = transition(check, {
      type: "probe_result",
      nowMs: 0,
      result: answerState("abandoned"),
    });
    expect(finishOf(abandoned.effects)).toMatchObject({ outcome: "abandoned" });
  });

  it.each(["lost_turn", "mount", "send_check"] as const)(
    "ends on outdated for %s, with no retry",
    (source) => {
      const step = transition(
        stateAt("probing", { source, hasSeenReplay: true }),
        {
          type: "probe_result",
          nowMs: 0,
          result: { kind: "state", state: "outdated", appended: [] },
        }
      );
      expect(step.state.phase).toBe("done");
      expect(finishOf(step.effects)).toMatchObject({ outcome: "outdated" });
    }
  );

  it("never invites a retry after a replay was seen in this run", () => {
    for (const source of [
      "lost_turn",
      "mount",
      "send_check",
    ] as ReconnectSource[]) {
      for (const state of ["abandoned", "not_stored"] as const) {
        const step = transition(
          stateAt("probing", { source, hasSeenReplay: true }),
          { type: "probe_result", nowMs: 0, result: answerState(state) }
        );
        expect(finishOf(step.effects)).toMatchObject({ outcome: "given_up" });
      }
    }
  });
});

describe("a replay", () => {
  const replaying = stateAt("replaying", { hasSeenReplay: true });
  const ended = (verdict: "answered" | "stream_error" | "lost" | "aborted") =>
    transition(replaying, { type: "replay_ended", verdict });

  it("ends with the answer when it reached its end", () => {
    expect(finishOf(ended("answered").effects)).toMatchObject({
      outcome: "answered_replay",
    });
  });

  it("ends on a stream error: the turn failed on the server", () => {
    expect(finishOf(ended("stream_error").effects)).toMatchObject({
      outcome: "stream_error",
    });
  });

  it("goes on asking when it was lost again", () => {
    const step = ended("lost");
    expect(step.state).toMatchObject({
      phase: "waiting",
      failures: 1,
      hasSeenReplay: true,
    });
  });

  it("is a cancel when it was aborted", () => {
    expect(finishOf(ended("aborted").effects)).toMatchObject({
      outcome: "cancelled",
    });
  });
});

describe("ending from outside", () => {
  const events: [LoopEvent, string][] = [
    [{ type: "stop", isTurnKnown: true }, "stopped"],
    [{ type: "cancel" }, "cancelled"],
    [{ type: "unmount" }, "unmounted"],
    [{ type: "deadline" }, "given_up"],
  ];
  const active: LoopPhase[] = ["waiting", "offline", "probing", "replaying"];

  it.each(active)("ends a loop that is %s on every outside event", (phase) => {
    for (const [event, outcome] of events) {
      const step = transition(stateAt(phase), event);
      expect(step.state.phase).toBe("done");
      expect(step.effects).toEqual([
        { type: "abort", replay: phase === "replaying" },
        { type: "finish", outcome, source: "lost_turn" },
      ]);
    }
  });
});

describe("events that do not belong to the phase", () => {
  const allEvents: LoopEvent[] = [
    { type: "wait_elapsed", isOnline: true },
    { type: "online" },
    { type: "probe_result", nowMs: 0, result: { kind: "live" } },
    { type: "replay_ended", verdict: "answered" },
    { type: "stop", isTurnKnown: true },
    { type: "cancel" },
    { type: "unmount" },
    { type: "deadline" },
  ];

  it.each(["idle", "done"] as const)("ignores everything when %s", (phase) => {
    for (const event of allEvents) {
      const step = transition(stateAt(phase), event);
      expect(step).toEqual({ state: stateAt(phase), effects: [] });
    }
  });

  it("ignores a late probe result or replay verdict in another phase", () => {
    for (const phase of ["waiting", "offline", "replaying"] as const) {
      expect(
        transition(stateAt(phase), {
          type: "probe_result",
          nowMs: 0,
          result: answerState("finished"),
        }).effects
      ).toEqual([]);
    }
    for (const phase of ["waiting", "offline", "probing"] as const) {
      expect(
        transition(stateAt(phase), {
          type: "replay_ended",
          verdict: "answered",
        }).effects
      ).toEqual([]);
    }
    expect(
      transition(stateAt("probing"), { type: "wait_elapsed", isOnline: true })
        .effects
    ).toEqual([]);
    expect(transition(stateAt("waiting"), { type: "online" }).effects).toEqual(
      []
    );
  });
});

describe("the grace period for not_stored", () => {
  const check = stateAt("probing", { source: "send_check", startedAtMs: 1000 });
  const notStoredAt = (nowMs: number) =>
    transition(check, {
      type: "probe_result",
      nowMs,
      result: answerState("not_stored"),
    });

  it("treats not_stored as pending before 20 s have passed since the request began", () => {
    for (const nowMs of [1000, 1500, 1000 + NOT_STORED_GRACE_MS - 1]) {
      const step = notStoredAt(nowMs);
      expect(step.state).toMatchObject({ phase: "waiting", failures: 1 });
      expect(finishOf(step.effects)).toBeUndefined();
    }
  });

  it("trusts not_stored from 20 s on", () => {
    for (const nowMs of [
      1000 + NOT_STORED_GRACE_MS,
      1000 + NOT_STORED_GRACE_MS + 5000,
    ]) {
      expect(finishOf(notStoredAt(nowMs).effects)).toMatchObject({
        outcome: "send_not_stored",
      });
    }
  });

  it("does not matter for a lost turn or a mount", () => {
    for (const source of ["lost_turn", "mount"] as const) {
      const step = transition(
        stateAt("probing", { source, startedAtMs: 1000 }),
        {
          type: "probe_result",
          nowMs: 1001,
          result: answerState("not_stored"),
        }
      );
      expect(finishOf(step.effects)).toMatchObject({ outcome: "abandoned" });
    }
  });

  it("does not delay abandoned for a send check", () => {
    const step = transition(check, {
      type: "probe_result",
      nowMs: 1001,
      result: answerState("abandoned"),
    });
    expect(finishOf(step.effects)).toMatchObject({ outcome: "abandoned" });
  });
});

describe("a refused probe", () => {
  const refusedWith = (status: number) =>
    transition(stateAt("probing"), {
      type: "probe_result",
      nowMs: 0,
      result: { kind: "refused", status },
    });

  it("ends on 401 with the unauthorized outcome", () => {
    expect(finishOf(refusedWith(401).effects)).toMatchObject({
      outcome: "refused_unauthorized",
    });
  });

  it.each([400, 403, 404])("ends on %s with the generic refusal", (status) => {
    expect(finishOf(refusedWith(status).effects)).toMatchObject({
      outcome: "refused",
    });
  });
});

describe("a loop with nothing to ask about", () => {
  it("ends at once instead of spinning until the deadline", () => {
    const step = transition(INITIAL_LOOP_STATE, {
      type: "start",
      source: "send_check",
      startedAtMs: 0,
      hasAnchor: false,
    });
    expect(step.state.phase).toBe("done");
    expect(step.effects).toEqual([
      { type: "finish", outcome: "given_up", source: "send_check" },
    ]);
  });
});

describe("Stop", () => {
  it("is a plain stop when the turn id is known", () => {
    const step = transition(stateAt("waiting"), {
      type: "stop",
      isTurnKnown: true,
    });
    expect(finishOf(step.effects)).toMatchObject({ outcome: "stopped" });
  });

  it("says so when there is no turn id to name to the server", () => {
    const step = transition(stateAt("probing"), {
      type: "stop",
      isTurnKnown: false,
    });
    expect(finishOf(step.effects)).toMatchObject({
      outcome: "stopped_unknown_turn",
    });
  });
});
