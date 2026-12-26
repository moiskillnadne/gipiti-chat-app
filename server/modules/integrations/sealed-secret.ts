import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Seals OAuth tokens before they are stored: AES-256-GCM with a key of its
 * own (`INTEGRATIONS_ENCRYPTION_KEY`, 32 bytes in base64), never `AUTH_SECRET`.
 *
 * `context` names the row the secret belongs to and is authenticated with it,
 * so a sealed value copied into another user's row does not open.
 */
const ALGORITHM = "aes-256-gcm";
const FORMAT_VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class SealedSecretError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SealedSecretError";
  }
}

const readKey = (): Buffer | null => {
  const encoded = process.env.INTEGRATIONS_ENCRYPTION_KEY?.trim();
  if (!encoded) {
    return null;
  }
  const key = Buffer.from(encoded, "base64");

  return key.length === KEY_BYTES ? key : null;
};

export const isSealingConfigured = (): boolean => readKey() !== null;

const requireKey = (): Buffer => {
  const key = readKey();
  if (!key) {
    throw new SealedSecretError(
      "INTEGRATIONS_ENCRYPTION_KEY must be 32 bytes in base64"
    );
  }

  return key;
};

export const sealSecret = (plaintext: string, context: string): string => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, requireKey(), iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);

  return `${FORMAT_VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64")}`;
};

export const openSecret = (sealed: string, context: string): string => {
  const [version, encoded] = sealed.split(".");
  if (version !== FORMAT_VERSION || !encoded) {
    throw new SealedSecretError("Unknown format of a sealed secret");
  }
  const key = requireKey();
  const bytes = Buffer.from(encoded, "base64");

  try {
    const decipher = createDecipheriv(
      ALGORITHM,
      key,
      bytes.subarray(0, IV_BYTES)
    );
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));

    return Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString("utf8");
  } catch (error) {
    throw new SealedSecretError("A sealed secret could not be opened", {
      cause: error,
    });
  }
};
