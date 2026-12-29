/**
 * The code of an invite link names an account, so our code passes it to no
 * analytics tool or client log: `/i/<code>` is reported as `/i`. Used by the
 * page views and events, the Vercel tools, the client error reports and the
 * `init` script of Yandex Metrika, which reports the first page by itself.
 * What Webvisor records on its own is not covered.
 */
export const INVITE_CODE_IN_URL = /\/i\/[0-9a-f]{10}.*$/;

export const maskInviteCode = (pathOrUrl: string): string =>
  pathOrUrl.replace(INVITE_CODE_IN_URL, "/i");
