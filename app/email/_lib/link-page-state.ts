/**
 * What the server learnt of the link: nothing to act on (`null`), or the
 * account's state. `"unreadable"`: the read failed, so the POST will tell.
 */
export type LinkViewRead =
  | { maskedEmail: string; isSubscribed: boolean; canResubscribe: boolean }
  | "unreadable"
  | null;

export type UnsubscribeState =
  | "unsubscribing"
  | "unsubscribed"
  | "resubscribed"
  | "failed"
  | "bad_link";

export type SubscribeState = "question" | "subscribed" | "failed" | "bad_link";

/** The state the unsubscribe page is rendered in, before any POST. */
export const getUnsubscribeState = ({
  view,
  isHandled,
  hasFailed,
}: {
  view: LinkViewRead;
  /** The page has already done its action for this opening of the link. */
  isHandled: boolean;
  /** A form sent without JavaScript did not work. */
  hasFailed: boolean;
}): UnsubscribeState => {
  if (view === null) {
    return "bad_link";
  }
  if (view !== "unreadable") {
    if (isHandled) {
      return view.isSubscribed ? "resubscribed" : "unsubscribed";
    }
    if (!view.isSubscribed) {
      return "unsubscribed";
    }
  }

  return hasFailed ? "failed" : "unsubscribing";
};

export const getSubscribeState = (view: LinkViewRead): SubscribeState => {
  if (view === null) {
    return "bad_link";
  }
  // Our fault, not the link's.
  if (view === "unreadable") {
    return "failed";
  }

  return view.isSubscribed ? "subscribed" : "question";
};
