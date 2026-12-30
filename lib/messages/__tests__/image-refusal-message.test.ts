import { describe, expect, it } from "vitest";
import { MAX_GENERATED_IMAGES_PER_TURN } from "@/lib/billing/constants";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { getTranslations } from "@/lib/i18n/translate";
import { getImageRefusalMessage } from "../image-refusal-message";

const translate = await getTranslations("chat.media");

describe("getImageRefusalMessage", () => {
  it("names the per-message limit", () => {
    // Act
    const message = getImageRefusalMessage("limit", translate);

    // Assert
    expect(message).toBe(
      `Лимит картинок в одном сообщении: ${MAX_GENERATED_IMAGES_PER_TURN}. Остальные можно создать следующим сообщением.`
    );
  });

  it("says the balance is not enough", () => {
    // Act
    const message = getImageRefusalMessage("balance", translate);

    // Assert
    expect(message).toBe(
      "Не хватает баланса на картинку. Пополните баланс и попробуйте снова."
    );
  });

  it("offers the email bonus beside the top-up", () => {
    // Act
    const message = getImageRefusalMessage("balance", translate, true);

    // Assert
    expect(message).toBe(
      `Не хватает баланса на картинку. Подтвердите почту в аккаунте, и мы добавим ${formatEmailBonusAmount()} на баланс, или пополните его.`
    );
  });

  it("gives no text for an image that was not refused", () => {
    // Act
    const message = getImageRefusalMessage(undefined, translate);

    // Assert
    expect(message).toBeUndefined();
  });
});
