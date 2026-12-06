import { describe, expect, it } from "vitest";

import { isStreamErrorCode, STREAM_ERROR_CODES } from "../stream-error-codes";

describe("isStreamErrorCode", () => {
  it.each(STREAM_ERROR_CODES)("accepts %s", (code) => {
    expect(isStreamErrorCode(code)).toBe(true);
  });

  it.each(["chat_stream:other", "raw provider text", "", 42, null, undefined])(
    "refuses %s",
    (value) => {
      expect(isStreamErrorCode(value)).toBe(false);
    }
  );
});
