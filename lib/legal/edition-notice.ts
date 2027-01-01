/**
 * The notice about a new edition of the legal texts (clause 18.1 of the offer),
 * shown to signed-in people in the chat and in the account. A next edition is a
 * new object here and new texts under `editionNotice` in
 * `messages/ru.server.json`.
 */
export const EDITION_NOTICE = {
  /** The date of the edition: closing one edition's notice keeps the next. */
  id: "2027-01-02",
  /** The notice is shown up to and including 2027-02-02, Moscow time. */
  hiddenFrom: "2027-02-03T00:00:00+03:00",
} as const;

/** Holds the id of the last edition whose notice was closed in this browser. */
export const EDITION_NOTICE_COOKIE = "gipiti_edition_notice";

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export const isEditionNoticeDue = (
  closedEditionId: string | undefined,
  now: Date
): boolean =>
  closedEditionId !== EDITION_NOTICE.id &&
  now.getTime() < Date.parse(EDITION_NOTICE.hiddenFrom);

/** What `document.cookie` is given when the notice is closed. */
export const buildClosedNoticeCookie = (isSecure: boolean): string =>
  `${EDITION_NOTICE_COOKIE}=${EDITION_NOTICE.id}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; samesite=lax${isSecure ? "; secure" : ""}`;
