/**
 * The values the double and the app must agree on. They are test values: the
 * double accepts nothing else, and no real service knows them.
 */
export const DOUBLE_HOST = "127.0.0.1";
export const DEFAULT_DOUBLE_PORT = 4010;
export const DOUBLE_HEALTH_PATH = "/__double/health";

export const DOUBLE_CREDENTIALS = {
  yandexClientId: "sign-in-double-yandex-client",
  yandexClientSecret: "sign-in-double-yandex-secret",
  vkClientId: "100500",
} as const;

/** 32 bytes in base64, for a test server that has no sealing key of its own. */
export const DOUBLE_ENCRYPTION_KEY =
  "c2lnbi1pbi1kb3VibGUtdGVzdC1vbmx5LWtleS0zMmI=";

/** The part of `process.env` the double reads. */
export type DoubleEnv = Record<string, string | undefined>;

const DEFAULT_APP_PORT = 3000;

/**
 * Follows the app's `PORT` (3000 gives 4010), so that two runs on one machine do
 * not share one double. `SIGN_IN_DOUBLE_PORT` wins over it.
 */
export const doublePort = (env: DoubleEnv): number =>
  Number(env.SIGN_IN_DOUBLE_PORT) ||
  DEFAULT_DOUBLE_PORT +
    (Number(env.PORT) || DEFAULT_APP_PORT) -
    DEFAULT_APP_PORT;

export const doubleOrigin = (port: number): string =>
  `http://${DOUBLE_HOST}:${port}`;

export class SignInDoubleRefusedError extends Error {
  constructor(reason: string) {
    super(`The sign-in double does not run here: ${reason}`);
    this.name = "SignInDoubleRefusedError";
  }
}

/** The double signs anybody in as anybody, so it stays off every deployment. */
export const assertDoubleMayRun = (env: DoubleEnv): void => {
  if (env.NODE_ENV === "production") {
    throw new SignInDoubleRefusedError("NODE_ENV is production");
  }
  if (env.VERCEL) {
    throw new SignInDoubleRefusedError("VERCEL is set");
  }
};
