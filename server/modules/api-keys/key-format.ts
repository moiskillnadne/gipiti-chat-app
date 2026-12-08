import { randomInt } from "node:crypto";

export const API_KEY_PREFIX = "sk-gipiti-";

const BASE62_ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const RANDOM_PART_LENGTH = 40;
const CHECKSUM_LENGTH = 6;
const VISIBLE_PREFIX_RANDOM_CHARACTERS = 4;
const LAST_CHARACTERS_SHOWN = 4;

export const API_KEY_LENGTH =
  API_KEY_PREFIX.length + RANDOM_PART_LENGTH + CHECKSUM_LENGTH;

export type GeneratedApiKey = {
  /** The full key. Shown to the user once; never stored or logged. */
  secret: string;
  /** `sk-gipiti-` and the first 4 random characters. */
  keyPrefix: string;
  /** The last 4 characters of the full key. */
  keyLast4: string;
};

const buildCrc32Table = (): Uint32Array => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let remainder = index;
    for (let bit = 0; bit < 8; bit += 1) {
      remainder =
        remainder & 1 ? (remainder >>> 1) ^ 0xed_b8_83_20 : remainder >>> 1;
    }
    table[index] = remainder >>> 0;
  }

  return table;
};

const CRC32_TABLE = buildCrc32Table();

/** CRC32 (IEEE) of the string's UTF-8 bytes, as an unsigned integer. */
const crc32Of = (text: string): number => {
  let crc = 0xff_ff_ff_ff;
  for (const byte of Buffer.from(text, "utf8")) {
    crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ byte) & 0xff];
  }

  return (crc ^ 0xff_ff_ff_ff) >>> 0;
};

/** Base62 of a non-negative integer, zero-padded on the left. */
const toBase62 = (value: number, length: number): string => {
  let remaining = value;
  let digits = "";
  while (remaining > 0) {
    digits = `${BASE62_ALPHABET[remaining % 62]}${digits}`;
    remaining = Math.floor(remaining / 62);
  }

  return digits.padStart(length, "0");
};

const checksumOf = (randomPart: string): string =>
  toBase62(crc32Of(randomPart), CHECKSUM_LENGTH);

/** `randomInt` draws uniformly (it rejects the biased range itself). */
const randomBase62 = (length: number): string =>
  Array.from(
    { length },
    () => BASE62_ALPHABET[randomInt(BASE62_ALPHABET.length)]
  ).join("");

export const generateApiKey = (): GeneratedApiKey => {
  const randomPart = randomBase62(RANDOM_PART_LENGTH);
  const secret = `${API_KEY_PREFIX}${randomPart}${checksumOf(randomPart)}`;

  return {
    secret,
    keyPrefix: `${API_KEY_PREFIX}${randomPart.slice(0, VISIBLE_PREFIX_RANDOM_CHARACTERS)}`,
    keyLast4: secret.slice(-LAST_CHARACTERS_SHOWN),
  };
};

const WELL_FORMED_KEY_PATTERN = new RegExp(
  `^${API_KEY_PREFIX}[0-9A-Za-z]{${RANDOM_PART_LENGTH + CHECKSUM_LENGTH}}$`
);

/**
 * Cheap check before any database lookup: prefix, length, alphabet and
 * checksum. Never throws, whatever the input.
 */
export const isWellFormedApiKey = (candidate: string): boolean => {
  if (
    typeof candidate !== "string" ||
    candidate.length !== API_KEY_LENGTH ||
    !WELL_FORMED_KEY_PATTERN.test(candidate)
  ) {
    return false;
  }

  const randomPart = candidate.slice(
    API_KEY_PREFIX.length,
    API_KEY_PREFIX.length + RANDOM_PART_LENGTH
  );
  const checksum = candidate.slice(API_KEY_PREFIX.length + RANDOM_PART_LENGTH);

  return checksumOf(randomPart) === checksum;
};
