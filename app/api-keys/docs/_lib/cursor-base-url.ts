const TRAILING_V1 = /\/v1\/?$/;
const TRAILING_SLASH = /\/+$/;

/**
 * The address Cursor needs: the public base URL with `/cursor` before `/v1`
 * (`…/v1` becomes `…/cursor/v1`). A base URL that does not end in `/v1` gets
 * `/cursor/v1` appended, so the result never points at the plain API.
 */
export const deriveCursorBaseUrl = (baseUrl: string): string => {
  if (TRAILING_V1.test(baseUrl)) {
    return baseUrl.replace(TRAILING_V1, "/cursor/v1");
  }

  return `${baseUrl.replace(TRAILING_SLASH, "")}/cursor/v1`;
};
