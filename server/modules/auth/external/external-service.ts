import { z } from "zod/v4";

import { fetchWithDeadline } from "@/server/http/fetch-with-deadline";

const REQUEST_TIMEOUT_MS = 10_000;
/** A token or a profile is a few kilobytes. */
const MAX_ANSWER_BYTES = 64 * 1024;
const MAX_PROVIDER_USER_ID_LENGTH = 128;
const MAX_EMAIL_LENGTH = 320;

export type ServiceCredentials = { clientId: string; clientSecret?: string };

export type AuthorizationRequest = {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  /** Ask the person again, though they have agreed before. */
  isConsentForced?: boolean;
};

export type ProfileRequest = {
  credentials: ServiceCredentials;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  state: string;
  /** VK only: its return brings it and its exchange needs it. */
  deviceId: string | null;
};

export type ServiceProfile = {
  providerUserId: string;
  /** As the service reported it: not proven. */
  email: string | null;
};

export type ExternalService = {
  buildAuthorizationUrl: (request: AuthorizationRequest) => string;
  fetchProfile: (request: ProfileRequest) => Promise<ServiceProfile>;
};

export type ServiceStep = "token" | "profile";

/** Carries only what is safe to log: never a code, a token or the answer. */
export class ExternalServiceError extends Error {
  readonly step: ServiceStep;
  readonly status?: number;
  /** An OAuth `error` identifier; free text is never kept. */
  readonly oauthError?: string;

  constructor(
    step: ServiceStep,
    reason: string,
    { status, oauthError }: { status?: number; oauthError?: string } = {}
  ) {
    super(`The sign-in service failed at ${step}: ${reason}`);
    this.name = "ExternalServiceError";
    this.step = step;
    this.status = status;
    this.oauthError = oauthError;
  }
}

const errorAnswerSchema = z.object({
  error: z.string().regex(/^[a-z_]{1,64}$/),
});

export const providerUserIdSchema = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().min(1).max(MAX_PROVIDER_USER_ID_LENGTH));

/** An address that is absent or unusable is null, never a failed sign-in. */
export const serviceEmailSchema = z
  .email()
  .max(MAX_EMAIL_LENGTH)
  .nullable()
  .catch(null);

const readBoundedText = async (
  response: Response,
  step: ServiceStep
): Promise<string> => {
  const reader = response.body?.getReader();
  if (!reader) {
    return "";
  }

  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return Buffer.concat(chunks).toString("utf8");
    }
    size += value.byteLength;
    if (size > MAX_ANSWER_BYTES) {
      await reader.cancel();
      throw new ExternalServiceError(step, "answer too large", {
        status: response.status,
      });
    }
    chunks.push(value);
  }
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** One request to a service: a deadline, no redirects, a checked answer. */
export const requestService = async <Answer>({
  url,
  init,
  step,
  schema,
}: {
  url: string;
  init: RequestInit;
  step: ServiceStep;
  schema: z.ZodType<Answer>;
}): Promise<Answer> => {
  try {
    return await fetchWithDeadline({
      url,
      init: { ...init, cache: "no-store", redirect: "error" },
      operation: `sign-in ${step}`,
      timeoutMs: REQUEST_TIMEOUT_MS,
      read: async (response) => {
        const text = await readBoundedText(response, step);
        const body = parseJson(text);
        // VK answers its errors with status 200.
        const failure = errorAnswerSchema.safeParse(body);
        if (failure.success || !response.ok) {
          throw new ExternalServiceError(step, "refused", {
            status: response.status,
            oauthError: failure.success ? failure.data.error : undefined,
          });
        }
        const answer = schema.safeParse(body);
        if (!answer.success) {
          throw new ExternalServiceError(step, "unexpected answer", {
            status: response.status,
          });
        }

        return answer.data;
      },
    });
  } catch (error) {
    if (error instanceof ExternalServiceError) {
      throw error;
    }
    // The cause may name the request, which carries secrets.
    throw new ExternalServiceError(step, "not reached");
  }
};

export const formRequest = (fields: Record<string, string>): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields),
});

export const withQuery = (
  address: string,
  params: Record<string, string>
): string => {
  const url = new URL(address);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }

  return url.toString();
};
