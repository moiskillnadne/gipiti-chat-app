export type ConsentBannerPhase =
  | "question"
  | "saving"
  | "done"
  | "error"
  | "closed";

export type ConsentBannerFacts = {
  phase: ConsentBannerPhase;
  /** A new chat with no messages, outside a project. */
  isEmptyNewChat: boolean;
  /** The server says to ask. It turns false once answered. */
  shouldOffer: boolean;
  /** Whether the balance was read: until then the spend banner may still come. */
  isBalanceRead: boolean;
  isSpendBannerVisible: boolean;
  isPaywallOpen: boolean;
  isEditionNoticeShown: boolean;
};

export const isConsentBannerShown = ({
  phase,
  isEmptyNewChat,
  shouldOffer,
  isBalanceRead,
  isSpendBannerVisible,
  isPaywallOpen,
  isEditionNoticeShown,
}: ConsentBannerFacts): boolean => {
  const isWaiting =
    !isBalanceRead ||
    isSpendBannerVisible ||
    isPaywallOpen ||
    isEditionNoticeShown;

  if (!isEmptyNewChat || isWaiting || phase === "closed") {
    return false;
  }

  // An answer on its way, saved or failed stays on screen whatever the server
  // now says.
  return phase !== "question" || shouldOffer;
};
