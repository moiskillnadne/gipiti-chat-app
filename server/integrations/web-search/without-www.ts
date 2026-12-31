const WWW_PREFIX = /^www\./;

export const withoutWww = (hostname: string): string =>
  hostname.replace(WWW_PREFIX, "");
