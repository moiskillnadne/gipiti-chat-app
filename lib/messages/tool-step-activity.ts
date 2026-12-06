type ToolStepActivityInput = {
  isLastInGroup: boolean;
  /** The tool part's `state`. */
  toolState: string;
  isMessageStreaming: boolean;
};

/** A tool part that has not produced its result yet. */
export const isToolStateRunning = (toolState: string): boolean =>
  toolState === "input-streaming" || toolState === "input-available";

/**
 * Whether a tool step still shows as running. A finished message can keep a
 * tool part in `input-available` (the step ended with a finish
 * reason other than `stop` or `tool-calls` right after the call, so the tool
 * never ran), and that part
 * must not show as running forever.
 */
export const isToolStepActive = ({
  isLastInGroup,
  toolState,
  isMessageStreaming,
}: ToolStepActivityInput): boolean =>
  isLastInGroup && isMessageStreaming && isToolStateRunning(toolState);
