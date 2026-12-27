import { describeCalendarTargets } from "@/server/modules/integrations/describe-calendar-targets";
import {
  describeLinearTargets,
  type TargetDescriber,
} from "@/server/modules/integrations/describe-targets";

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
};

export type IntegrationProvider = {
  id: IntegrationProviderId;
  /** A product name, shown to the model and to the user as it is. */
  name: string;
  /** What the service is for, for the model. */
  modelHint: string;
  serverUrl: string;
  oauth: GoogleOAuthConfig | DiscoveredOAuthConfig;
  /**
   * Tools never offered, because the access we ask for does not cover them:
   * a call would always fail.
   */
  isToolHidden?: (toolName: string) => boolean;
  /** Names what a proposed change points at, when its arguments only have ids. */
  describeTargets?: TargetDescriber;
  /**
   * The server may ask the user before it makes a change (MCP form
   * elicitation). It refuses a client that cannot show the question.
   */
  asksForApproval?: boolean;
};

/** Labels, spam, trash and filters need `gmail.modify`, which we do not ask for. */
const GMAIL_MODIFY_TOOL_PATTERN =
  /^(?:(?:apply|unlabel|label|mark|unmark|trash|untrash)_|create_label$|update_label$|delete_label$|update_message_labels$|create_filter$|delete_filter$|list_filters$)/;

const PROVIDERS: Readonly<Record<IntegrationProviderId, IntegrationProvider>> =
  {
    gmail: {
      id: "gmail",
      name: "Gmail",
      modelHint: "the user's email: search, read, draft, send",
      serverUrl: "https://gmailmcp.googleapis.com/mcp/v1",
      oauth: {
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
      oauth: {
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
      oauth: {
        kind: "discovered",
        metadataUrl:
          "https://mcp.linear.app/.well-known/oauth-authorization-server",
        trustedHost: "linear.app",
        scopes: ["read", "write"],
      },
      describeTargets: describeLinearTargets,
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
