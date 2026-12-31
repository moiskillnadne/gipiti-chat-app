/** Copy the landings by task share. */

import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import { WELCOME_GRANT_MAJOR_UNITS } from "@/lib/billing/constants";
import {
  NEW_USER_BONUS_BREAKDOWN_RU,
  NEW_USER_BONUS_UP_TO_RU,
} from "@/lib/marketing/landing-content";
import type { LandingStep } from "@/lib/marketing/model-landings/types";

const BYTES_PER_MEGABYTE = 1024 * 1024;

export const MAX_FILE_MEGABYTES = MAX_ATTACHMENT_BYTES / BYTES_PER_MEGABYTE;

/** The end of every lead: what one can start with. */
export const BONUS_SENTENCE = `Начать можно с бонуса для новых пользователей: ${WELCOME_GRANT_MAJOR_UNITS}\u00a0₽ на баланс сразу после регистрации, всего ${NEW_USER_BONUS_UP_TO_RU}. Карта не нужна.`;

export const signUpStep: LandingStep = {
  title: "Зарегистрируйтесь",
  text: `Карта не нужна. Новым пользователям: ${NEW_USER_BONUS_BREAKDOWN_RU}.`,
};
