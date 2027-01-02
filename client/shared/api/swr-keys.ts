/**
 * SWR cache keys of the v1 reads, in one place so that code which changes
 * the data can revalidate them with `mutate(KEY)`.
 */
export const PROMPTS_SWR_KEY = ["v1", "prompts"] as const;
export const FAVORITE_PROMPTS_SWR_KEY = [
  "v1",
  "me",
  "favorite-prompts",
] as const;

/** How many chats one page of the sidebar history holds. */
export const CHAT_HISTORY_PAGE_SIZE = 20;

/** The key of one page of the history; `cursor` is `null` for the first. */
export type ChatHistoryKey = readonly [
  "v1",
  "chats",
  typeof CHAT_HISTORY_PAGE_SIZE,
  string | null,
];

/**
 * The page-key loader of the sidebar history (`useSWRInfinite`). It is also
 * what code outside the sidebar passes to `unstable_serialize` to revalidate
 * or rewrite the whole list, so there is exactly one of it.
 */
export const getChatHistoryKey = (
  pageIndex: number,
  previousPage: { nextCursor: string | null } | null
): ChatHistoryKey | null => {
  if (pageIndex === 0) {
    return ["v1", "chats", CHAT_HISTORY_PAGE_SIZE, null];
  }
  if (!previousPage || previousPage.nextCursor === null) {
    return null;
  }

  return ["v1", "chats", CHAT_HISTORY_PAGE_SIZE, previousPage.nextCursor];
};

/**
 * The votes of a chat. The caller passes `null` instead of this key while the
 * chat has fewer than two messages.
 */
export const getChatVotesKey = (
  chatId: string
): readonly ["v1", "chats", string, "votes"] => [
  "v1",
  "chats",
  chatId,
  "votes",
];

/**
 * The balance and the spend progress. The composer's spend banner and the
 * usage summary read the same endpoint, so one request serves both, and a
 * chat turn revalidates this key after its charge.
 */
export const BILLING_BALANCE_SWR_KEY = [
  "v1",
  "me",
  "billing",
  "balance",
] as const;

/** Whether the account may see the payment window in the chat. */
export const PAYWALL_SWR_KEY = ["v1", "me", "paywall"] as const;

/** The consent to GIPITI's letters. */
export const EMAIL_PREFERENCES_SWR_KEY = [
  "v1",
  "me",
  "email-preferences",
] as const;

/** How many transactions one page of the usage table holds. */
export const TRANSACTION_PAGE_SIZE = 20;

/** Which rows the usage table shows; `null` is all of them (nothing is sent). */
export type TransactionSourceFilter = "chat" | "api" | null;

/**
 * The key of one page of the usage table; `cursor` is `null` for the first and
 * `source` is `null` for the unfiltered list.
 */
export type TransactionPageKey = readonly [
  "v1",
  "me",
  "billing",
  "transactions",
  typeof TRANSACTION_PAGE_SIZE,
  string | null,
  TransactionSourceFilter,
];

export const getTransactionPageKey = (
  cursor: string | null,
  source: TransactionSourceFilter = null
): TransactionPageKey => [
  "v1",
  "me",
  "billing",
  "transactions",
  TRANSACTION_PAGE_SIZE,
  cursor,
  source,
];

/** A month's spend by type; `null` is the current month (nothing is sent). */
export const getSpendingKey = (
  month: string | null
): readonly ["v1", "me", "billing", "spending", string | null] => [
  "v1",
  "me",
  "billing",
  "spending",
  month,
];

/** The same month day by day; `null` is the current month. */
export const getSpendingDaysKey = (
  month: string | null
): readonly ["v1", "me", "billing", "spending", "days", string | null] => [
  "v1",
  "me",
  "billing",
  "spending",
  "days",
  month,
];

/**
 * The caller's projects (the whole list). The composer's picker, the sidebar and
 * the projects section share it.
 */
export const PROJECTS_SWR_KEY = ["v1", "projects"] as const;

/** The caller's archived projects. */
export const ARCHIVED_PROJECTS_SWR_KEY = [
  "v1",
  "projects",
  "archived",
] as const;

/** The key of the title search over the chats of projects. */
export const getProjectChatSearchKey = (
  query: string
): readonly ["v1", "chats", "in-project-search", string] => [
  "v1",
  "chats",
  "in-project-search",
  query,
];

/** How many chats the sidebar shows under the open chat's project. */
export const SIDEBAR_PROJECT_CHATS_LIMIT = 3;

export const getSidebarProjectChatsKey = (
  projectId: string
): readonly ["v1", "projects", string, "chats"] => [
  "v1",
  "projects",
  projectId,
  "chats",
];

/** The first page of the chats on a project's page. */
export const getProjectChatsKey = (
  projectId: string
): readonly ["v1", "projects", string, "chats", "page"] => [
  "v1",
  "projects",
  projectId,
  "chats",
  "page",
];

export const getProjectFilesKey = (
  projectId: string
): readonly ["v1", "projects", string, "files"] => [
  "v1",
  "projects",
  projectId,
  "files",
];

/** The chats offered to be added to a project, by the title typed. */
export const getAddableChatsKey = (
  query: string
): readonly ["v1", "chats", "add-to-project", string] => [
  "v1",
  "chats",
  "add-to-project",
  query,
];

/** Matches the chats of every project, to read them again after a change. */
export const isProjectChatsKey = (key: unknown): boolean =>
  Array.isArray(key) && key[1] === "projects" && key[3] === "chats";

/** The key of one project read on its own (it may be archived). */
export const getProjectKey = (
  projectId: string
): readonly ["v1", "projects", string] => ["v1", "projects", projectId];

/** The services the caller can connect, with their connections. */
export const INTEGRATIONS_SWR_KEY = ["v1", "me", "integrations"] as const;

/** One change that waits for the caller's approval, or its outcome. */
export const getIntegrationActionKey = (
  actionId: string
): readonly ["v1", "me", "integration-actions", string] => [
  "v1",
  "me",
  "integration-actions",
  actionId,
];

/** The ways to sign in to the caller's account. */
export const SIGN_IN_METHODS_SWR_KEY = ["v1", "me", "sign-in-methods"] as const;

/** The caller's API keys with the access state and the summary (one request). */
export const API_KEYS_SWR_KEY = ["v1", "me", "api-keys"] as const;

/** Every memory of the caller with its size: the list of the memory screen. */
export const MEMORIES_SWR_KEY = ["v1", "memories"] as const;

/** One memory with its facts; `null` is the account memory. */
export const getMemoryKey = (
  projectId: string | null
): readonly ["v1", "memory", string | null] => ["v1", "memory", projectId];
