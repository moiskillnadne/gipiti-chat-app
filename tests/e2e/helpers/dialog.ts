import type { Locator } from "@playwright/test";

/**
 * Waits until the dialog has stopped moving. A click that lands while it is
 * still animating in can be lost.
 */
const waitForDialogAnimations = (dialog: Locator): Promise<void> =>
  dialog.evaluate(async (element) => {
    const finite = element
      .getAnimations({ subtree: true })
      .filter((animation) =>
        Number.isFinite(animation.effect?.getComputedTiming().endTime)
      );

    await Promise.allSettled(finite.map((animation) => animation.finished));
  });

export const clickInDialog = async (
  dialog: Locator,
  buttonName: string
): Promise<void> => {
  await waitForDialogAnimations(dialog);
  await dialog.getByRole("button", { name: buttonName }).click();
};
