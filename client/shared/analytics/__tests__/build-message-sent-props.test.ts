import { describe, expect, it } from "vitest";

import { analyticsEventSchemas } from "@/core/analytics/events";
import { buildMessageSentProps } from "../build-message-sent-props";

const textParts = [{ type: "text" }];

describe("buildMessageSentProps", () => {
  it("describes a plain text turn", () => {
    const props = buildMessageSentProps({
      modelId: "grok-4.7",
      parts: textParts,
      wasChatEmpty: true,
    });

    expect(props).toEqual({
      modelId: "grok-4.7",
      mode: "text",
      isFirstInChat: true,
      hasAttachments: false,
    });
    expect(analyticsEventSchemas.message_sent.safeParse(props).success).toBe(
      true
    );
  });

  it("marks a turn with a file part as having attachments", () => {
    const props = buildMessageSentProps({
      modelId: "grok-4.7",
      parts: [{ type: "file" }, ...textParts],
      wasChatEmpty: false,
    });

    expect(props.hasAttachments).toBe(true);
    expect(props.isFirstInChat).toBe(false);
  });

  it("uses the image mode for an image generation model", () => {
    const props = buildMessageSentProps({
      modelId: "grok-imagine-image",
      parts: textParts,
      wasChatEmpty: false,
    });

    expect(props.mode).toBe("image");
  });
});
