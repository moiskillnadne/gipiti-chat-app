type NextPageInput = {
  pageCount: number;
  hasNoChats: boolean;
  isSentinelInView: boolean;
  hasReachedEnd: boolean;
  isValidating: boolean;
  hasReadError: boolean;
};

/**
 * Whether the history should ask for its next page now. The sentinel below the
 * list is a state, not a one-time event: a request it could not make while a
 * validation was in flight is made as soon as that validation ends. A request
 * in flight is `isValidating` alone: when a mutation makes SWR discard a
 * page's result, no page arrives, and only a new request can recover. With every
 * loaded chat gone the sentinel may not re-enter, so that case asks as well.
 */
export const shouldLoadNextPage = ({
  pageCount,
  hasNoChats,
  isSentinelInView,
  hasReachedEnd,
  isValidating,
  hasReadError,
}: NextPageInput): boolean => {
  if (pageCount === 0 || hasReachedEnd || isValidating || hasReadError) {
    return false;
  }
  return isSentinelInView || hasNoChats;
};
