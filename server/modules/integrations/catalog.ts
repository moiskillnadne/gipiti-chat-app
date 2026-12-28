import { describeCalendarTargets } from "@/server/modules/integrations/describe-calendar-targets";
import {
  describeLinearTargets,
  type TargetDescriber,
} from "@/server/modules/integrations/describe-targets";
import { describeYougileTargets } from "@/server/modules/integrations/describe-yougile-targets";
import type { McpTarget } from "@/server/modules/integrations/mcp-client";
import type { SearchWords } from "@/server/modules/integrations/rank-tools";

/**
 * The services a user can connect. Each one is an official remote MCP server
 * run by its vendor, so there is no user-typed address anywhere in this module.
 *
 * Tools are not listed here: they are read from the server (`tools/list`) and
 * change without notice. What we own is the access asked for and the rule that
 * decides which calls need the user's confirmation (`tool-definitions.ts`).
 */
export const INTEGRATION_PROVIDER_IDS = [
  "gmail",
  "google_calendar",
  "linear",
  "yougile",
  "kaiten",
  "planfix",
  "bitrix24",
  "mpstats",
  "yandex_disk",
] as const;

export type IntegrationProviderId = (typeof INTEGRATION_PROVIDER_IDS)[number];

type GoogleOAuthConfig = { kind: "google"; scopes: readonly string[] };

/** The authorization server is discovered and our client registers itself. */
type DiscoveredOAuthConfig = {
  kind: "discovered";
  metadataUrl: string;
  /** Every endpoint of the metadata must be on this host or below it. */
  trustedHost: string;
  scopes: readonly string[];
  /**
   * The resource the tokens are asked for (RFC 8707), when the server does not
   * name itself by its MCP address. Without it `serverUrl` is sent.
   */
  resource?: string;
  /** Whether the server has an address to revoke our access at. */
  hasRevocation: boolean;
};

/** The user makes a token in the service and pastes it: no consent screen. */
type TokenAuthConfig = {
  kind: "token";
  /** The word before the token in the `Authorization` header. */
  scheme: AuthorizationScheme;
  /** Where the user is sent to take the token. */
  tokenPageUrl: string;
};

export type AuthorizationScheme = "Bearer" | "OAuth";

export type IntegrationProvider = {
  id: IntegrationProviderId;
  /** A product name, shown to the model and to the user as it is. */
  name: string;
  /** What the service is for, for the model. */
  modelHint: string;
  serverUrl: string;
  auth: GoogleOAuthConfig | DiscoveredOAuthConfig | TokenAuthConfig;
  /**
   * Tools never offered: the access we ask for does not cover them, so a call
   * would always fail, or the call leads nowhere because a step of it is one we
   * never take.
   */
  isToolHidden?: (toolName: string) => boolean;
  /** Names what a proposed change points at, when its arguments only have ids. */
  describeTargets?: TargetDescriber;
  /**
   * The server may ask the user before it makes a change (MCP form
   * elicitation). It refuses a client that cannot show the question.
   */
  asksForApproval?: boolean;
  /**
   * What the server puts before every tool name. A name is judged as reading
   * or changing by what follows it.
   */
  toolNamespace?: string;
  /** Words of a query that the service's tool names say otherwise. */
  searchWords?: SearchWords;
};

/** A service connected on its consent screen. */
export type OAuthProvider = IntegrationProvider & {
  auth: GoogleOAuthConfig | DiscoveredOAuthConfig;
};

export type TokenProvider = IntegrationProvider & { auth: TokenAuthConfig };

/** Labels, spam, trash and filters need `gmail.modify`, which we do not ask for. */
const GMAIL_MODIFY_TOOL_PATTERN =
  /^(?:(?:apply|unlabel|label|mark|unmark|trash|untrash)_|create_label$|update_label$|delete_label$|update_message_labels$|create_filter$|delete_filter$|list_filters$)/;

/**
 * Read, add and update only. Deliberately no `*_delete`, no `system_settings`
 * and no `planner_manage`: nothing here removes data or reconfigures the account.
 */
const PLANFIX_SCOPES = [
  "contact_readonly",
  "contact_add",
  "contact_update",
  "task_readonly",
  "task_add",
  "task_update",
  "project_readonly",
  "project_add",
  "project_update",
  "user_readonly",
  "comment_readonly",
  "comment_add",
  "comment_update",
  "datatag_readonly",
  "file_readonly",
  "directory_readonly",
  "report_readonly",
  "object_readonly",
  "planner_readonly",
  "userinfo",
] as const;

const PROVIDERS: Readonly<Record<IntegrationProviderId, IntegrationProvider>> =
  {
    gmail: {
      id: "gmail",
      name: "Gmail",
      modelHint: "the user's email: search, read, draft, send",
      serverUrl: "https://gmailmcp.googleapis.com/mcp/v1",
      auth: {
        kind: "google",
        scopes: [
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://www.googleapis.com/auth/gmail.compose",
        ],
      },
      isToolHidden: (toolName) => GMAIL_MODIFY_TOOL_PATTERN.test(toolName),
      asksForApproval: true,
    },
    google_calendar: {
      id: "google_calendar",
      name: "Google Calendar",
      modelHint: "the user's calendar: events, free time, invitations",
      serverUrl: "https://calendarmcp.googleapis.com/mcp/v1",
      auth: {
        kind: "google",
        scopes: [
          "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
          "https://www.googleapis.com/auth/calendar.events.freebusy",
          "https://www.googleapis.com/auth/calendar.events",
        ],
      },
      describeTargets: describeCalendarTargets,
      asksForApproval: true,
    },
    linear: {
      id: "linear",
      name: "Linear",
      modelHint: "the user's Linear workspace: issues, projects, comments",
      serverUrl: "https://mcp.linear.app/mcp",
      auth: {
        kind: "discovered",
        metadataUrl:
          "https://mcp.linear.app/.well-known/oauth-authorization-server",
        trustedHost: "linear.app",
        hasRevocation: true,
        scopes: ["read", "write"],
      },
      describeTargets: describeLinearTargets,
    },
    yougile: {
      id: "yougile",
      name: "YouGile",
      modelHint: "the user's YouGile company: tasks, boards, chats",
      serverUrl: "https://ru.yougile.com/data/ai/mcp",
      auth: {
        kind: "discovered",
        metadataUrl:
          "https://ru.yougile.com/.well-known/oauth-authorization-server",
        trustedHost: "yougile.com",
        hasRevocation: true,
        scopes: ["read-write"],
      },
      describeTargets: describeYougileTargets,
      // Its descriptions are Russian, so only the words of its names match.
      searchWords: {
        synonyms: { board: ["tree"], column: ["tree"], details: ["data"] },
        implied: {
          list: ["search"],
          find: ["search"],
          project: ["tree"],
          projects: ["tree"],
          create: ["manage"],
          update: ["manage"],
          move: ["manage"],
          mark: ["manage"],
          rename: ["manage", "structure"],
          assign: ["set", "assigned"],
          comment: ["send", "chat", "message"],
          delete: ["change", "object", "lifecycle"],
          remove: ["change", "object", "lifecycle"],
          archive: ["change", "object", "lifecycle"],
          restore: ["change", "object", "lifecycle"],
          employee: ["list", "users"],
          employees: ["list", "users"],
        },
      },
    },
    kaiten: {
      id: "kaiten",
      name: "Kaiten",
      modelHint: "the user's Kaiten workspace: boards and cards",
      serverUrl: "https://mcp.kaiten.ru/mcp",
      auth: {
        kind: "discovered",
        metadataUrl:
          "https://mcp.kaiten.ru/.well-known/oauth-authorization-server/auth",
        trustedHost: "kaiten.ru",
        hasRevocation: false,
        scopes: ["mcp:read", "mcp:write"],
      },
    },
    planfix: {
      id: "planfix",
      name: "Планфикс",
      modelHint:
        "the user's Planfix account: tasks, projects, contacts, comments",
      serverUrl: "https://mcp.planfix.ru/mcp",
      auth: {
        kind: "discovered",
        metadataUrl:
          "https://auth.planfix.ru/.well-known/oauth-authorization-server",
        trustedHost: "planfix.ru",
        hasRevocation: true,
        scopes: PLANFIX_SCOPES,
      },
    },
    bitrix24: {
      id: "bitrix24",
      name: "Битрикс24",
      modelHint:
        "the user's Bitrix24 account: CRM, tasks, company structure, mail",
      serverUrl: "https://mcp.bitrix24.tech/mcp/",
      auth: {
        kind: "discovered",
        metadataUrl:
          "https://mcp.bitrix24.tech/.well-known/oauth-authorization-server",
        trustedHost: "bitrix24.tech",
        hasRevocation: false,
        scopes: ["auth", "profile"],
        resource: "https://mcp.bitrix24.tech",
      },
    },
    mpstats: {
      id: "mpstats",
      name: "MPStats",
      modelHint:
        "the user's MPStats: analytics of goods, niches, brands and competitors on Wildberries and Ozon",
      serverUrl: "https://mcp.mpstats.io/mcp",
      auth: {
        kind: "token",
        scheme: "Bearer",
        tokenPageUrl: "https://mpstats.io/",
      },
    },
    yandex_disk: {
      id: "yandex_disk",
      name: "Яндекс Диск",
      modelHint:
        "the user's Yandex Disk: find files and folders, give links, create and move folders, share. It does not read what is inside a file. A download link is temporary, opens the file for anyone who has it, and is for the user to open: never ask for it back. To have a file read, the user attaches it to the chat",
      serverUrl: "https://mcp.360.yandex.net/v1/disk/mcp",
      toolNamespace: "disk.",
      // It only returns an address to upload a file to, and we never upload.
      isToolHidden: (toolName) => toolName === "disk.create_file",
      // Its tools call files and folders "items", and a link to one a "url".
      searchWords: {
        synonyms: { file: ["item"], folder: ["item"], link: ["url"] },
        implied: {
          download: ["url"],
          share: ["public", "link"],
          rename: ["move"],
        },
      },
      auth: {
        kind: "token",
        scheme: "OAuth",
        // The page and its client id are Yandex's own, from its public guide.
        tokenPageUrl:
          "https://oauth.yandex.ru/authorize?response_type=token&client_id=da1cbaa895264f08a7f883ba39427032",
      },
    },
  };

export const listIntegrationProviders = (): IntegrationProvider[] =>
  INTEGRATION_PROVIDER_IDS.map((id) => PROVIDERS[id]);

export const getIntegrationProvider = (
  id: IntegrationProviderId
): IntegrationProvider => PROVIDERS[id];

export const isIntegrationProviderId = (
  value: string
): value is IntegrationProviderId =>
  (INTEGRATION_PROVIDER_IDS as readonly string[]).includes(value);

export const isOAuthProvider = (
  provider: IntegrationProvider
): provider is OAuthProvider => provider.auth.kind !== "token";

export const isTokenProvider = (
  provider: IntegrationProvider
): provider is TokenProvider => provider.auth.kind === "token";

/** How every request to a service's MCP server is addressed and authorised. */
export const toMcpTarget = (
  { serverUrl, auth }: IntegrationProvider,
  accessToken: string,
  abortSignal?: AbortSignal
): McpTarget => ({
  serverUrl,
  // OAuth tokens are always sent as bearer tokens (RFC 6750).
  scheme: auth.kind === "token" ? auth.scheme : "Bearer",
  accessToken,
  abortSignal,
});
