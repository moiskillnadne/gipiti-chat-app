const BYTES_IN_MEGABYTE = 1_000_000;

/** The first Android version of each API level the schema allows. */
const ANDROID_VERSIONS: Record<number, string> = {
  21: "5.0",
  22: "5.1",
  23: "6.0",
  24: "7.0",
  25: "7.1",
  26: "8.0",
  27: "8.1",
  28: "9",
  29: "10",
  30: "11",
  31: "12",
  32: "12",
  33: "13",
  34: "14",
  35: "15",
  36: "16",
};

export const toMegabytes = (bytes: number): number =>
  Math.round(bytes / BYTES_IN_MEGABYTE);

export const toAndroidVersion = (minSdk: number): string =>
  ANDROID_VERSIONS[minSdk];

/** «12 января»; the year is added only when it is not the current one. */
export const formatReleaseDate = (
  date: string,
  now: Date = new Date()
): string => {
  const releaseDate = new Date(`${date}T00:00:00Z`);
  const isThisYear = releaseDate.getUTCFullYear() === now.getUTCFullYear();

  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    ...(!isThisYear && { year: "numeric" }),
    timeZone: "UTC",
  })
    .format(releaseDate)
    .replace(" г.", "");
};
