const REQUEST_ID_PATTERN = /^[\w-]{8,64}$/;

/** The id of a request in logs: the client's own when it is well formed. */
export const requestIdOf = (request: Request): string => {
  const proposed = request.headers.get("x-request-id");

  return proposed && REQUEST_ID_PATTERN.test(proposed)
    ? proposed
    : crypto.randomUUID();
};
