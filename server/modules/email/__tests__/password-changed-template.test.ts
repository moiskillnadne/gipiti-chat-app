import { describe, expect, it, vi } from "vitest";

import {
  getPasswordChangedEmailHtml,
  getPasswordChangedEmailText,
} from "@/server/modules/email/templates/password-changed";

vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: { supportEmail: "support@example.test" },
}));

const props = {
  timestamp: new Date("2026-12-29T10:00:00.000Z"),
  resetUrl: "https://gipiti.test/forgot-password",
};

describe("the password changed letter", () => {
  it.each([getPasswordChangedEmailHtml, getPasswordChangedEmailText])(
    "mentions the disconnected services only when there were any",
    (render) => {
      expect(render(props)).not.toContain("подключённые сервисы");
      expect(render({ ...props, hasDisconnectedServices: true })).toContain(
        "Вход через подключённые сервисы отключён"
      );
    }
  );
});
