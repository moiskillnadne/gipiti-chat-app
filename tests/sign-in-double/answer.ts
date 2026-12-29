import type { IncomingMessage } from "node:http";

import type { DoubleAnswer, DoubleOutcome, DoubleProfile } from "./types";

/**
 * One encoding of an answer for the three ways to give it: the buttons of the
 * page, the query of the authorize address and the cookie.
 */
export const ANSWER_FIELDS = {
  outcome: "double_outcome",
  id: "double_id",
  email: "double_email",
  firstName: "double_first_name",
  lastName: "double_last_name",
} as const;

export const ANSWER_COOKIE = "sign_in_double_answer";

const OUTCOMES: readonly string[] = [
  "approve",
  "cancel",
  "down",
  "slow",
  "profile-down",
] satisfies DoubleOutcome[];

export const answerToParams = (answer: DoubleAnswer): URLSearchParams => {
  const params = new URLSearchParams({
    [ANSWER_FIELDS.outcome]: answer.outcome,
  });
  if (answer.outcome === "cancel") {
    return params;
  }
  const { id, email, firstName, lastName } = answer.profile;
  const fields = { id, email, firstName, lastName };
  for (const [key, value] of Object.entries(fields)) {
    if (value) {
      params.set(ANSWER_FIELDS[key as keyof DoubleProfile], value);
    }
  }

  return params;
};

/** `null` when there is no answer, or one without the id it needs. */
export const answerFromParams = (
  params: URLSearchParams
): DoubleAnswer | null => {
  const outcome = params.get(ANSWER_FIELDS.outcome);
  if (!(outcome && OUTCOMES.includes(outcome))) {
    return null;
  }
  if (outcome === "cancel") {
    return { outcome };
  }
  const id = params.get(ANSWER_FIELDS.id)?.trim();
  if (!id) {
    return null;
  }

  return {
    outcome: outcome as Exclude<DoubleOutcome, "cancel">,
    profile: {
      id,
      email: params.get(ANSWER_FIELDS.email)?.trim() || undefined,
      firstName: params.get(ANSWER_FIELDS.firstName) || undefined,
      lastName: params.get(ANSWER_FIELDS.lastName) || undefined,
    },
  };
};

export const answerFromCookie = (
  request: IncomingMessage
): DoubleAnswer | null => {
  const prefix = `${ANSWER_COOKIE}=`;
  const value = request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  if (!value) {
    return null;
  }

  return answerFromParams(new URLSearchParams(decodeURIComponent(value)));
};
