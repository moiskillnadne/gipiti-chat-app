import { requireAuth } from "@/server/api/_kit/middleware";
import {
  toIntegrationActionDto,
  toIntegrationDto,
} from "@/server/api/v1/_mappers/integration";
import { v1 } from "@/server/api/v1/implementer";
import {
  checkIntegrationConnectRateLimit,
  checkIntegrationRequestRateLimit,
} from "@/server/http/rate-limit";
import { readAppIntegrationReturn } from "@/server/http/read-app-integration-return";
import { readEnabledIntegrations } from "@/server/http/read-enabled-integrations";
import { isUuid } from "@/server/modules/api-keys/is-uuid";
import { toAppStatePrefix } from "@/server/modules/integrations/app-return";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
  isIntegrationProviderId,
  isTokenProvider,
} from "@/server/modules/integrations/catalog";
import { completeAppConnection } from "@/server/modules/integrations/complete-app-connection";
import { connectWithToken } from "@/server/modules/integrations/connect-with-token";
import {
  decideIntegrationAction,
  InvalidChoiceError,
} from "@/server/modules/integrations/decide-action";
import { disconnectIntegration } from "@/server/modules/integrations/disconnect-integration";
import { getIntegrationAccess } from "@/server/modules/integrations/get-integration-access";
import { listIntegrations } from "@/server/modules/integrations/list-integrations";
import { getActionOfUser } from "@/server/modules/integrations/queries/actions";
import { requestIntegration } from "@/server/modules/integrations/request-integration";
import { startConnection } from "@/server/modules/integrations/start-connection";

/** The enabled services, and what the account may do with them. */
const readAccess = async (userId: string) => {
  const enabledProviders = await readEnabledIntegrations(userId);
  const access = await getIntegrationAccess({
    userId,
    isEnabled: enabledProviders.size > 0,
  });

  return { enabledProviders, access };
};

const FORBIDDEN_REASONS = {
  disabled: "integrations_unavailable",
  purchase_required: "purchase_required",
} as const;

/** A service just connected, as `GET /me/integrations` lists it. */
const readConnected = async (
  userId: string,
  provider: IntegrationProviderId,
  enabledProviders: ReadonlySet<IntegrationProviderId>
) => {
  const items = await listIntegrations(userId, enabledProviders);
  const connected = items.find((item) => item.provider === provider);
  if (!connected) {
    throw new Error("A connected service is not listed");
  }

  return toIntegrationDto(connected);
};

export const meIntegrationsRouter = {
  list: v1.me.integrations.list
    .use(requireAuth)
    .handler(async ({ context }) => {
      const { userId } = context.principal;
      const { enabledProviders, access: state } = await readAccess(userId);
      const items =
        state === "disabled"
          ? []
          : await listIntegrations(userId, enabledProviders);

      return { items: items.map(toIntegrationDto), access: { state } };
    }),

  authorize: v1.me.integrations.authorize
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId, sessionId } = context.principal;
      let statePrefix: string | undefined;
      if (input.appRedirect !== undefined) {
        // Only an access token can finish it, so only one may start it.
        if (sessionId === null) {
          throw errors.UNAUTHORIZED({ data: { reason: "bearer_required" } });
        }
        const prefix = toAppStatePrefix(input.appRedirect);
        if (!prefix) {
          throw errors.BAD_REQUEST({
            data: { reason: "invalid_app_redirect" },
          });
        }
        if (!(await readAppIntegrationReturn(userId))) {
          throw errors.FORBIDDEN({
            data: { reason: "app_return_unavailable" },
          });
        }
        statePrefix = prefix;
      }
      const { enabledProviders, access } = await readAccess(userId);
      if (access !== "available") {
        throw errors.FORBIDDEN({ data: { reason: FORBIDDEN_REASONS[access] } });
      }
      if (
        !(
          isIntegrationProviderId(input.provider) &&
          enabledProviders.has(input.provider)
        )
      ) {
        throw errors.NOT_FOUND();
      }
      const limit = await checkIntegrationConnectRateLimit(userId);
      if (!limit.success) {
        throw errors.TOO_MANY_REQUESTS();
      }

      const result = await startConnection(userId, input.provider, statePrefix);
      switch (result.kind) {
        case "started":
          return { authorizationUrl: result.authorizationUrl };
        case "not_configured":
          throw errors.NOT_FOUND();
        case "service_unavailable":
          throw errors.UPSTREAM_ERROR();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  completeAuthorization: v1.me.integrations.completeAuthorization
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId, sessionId } = context.principal;
      // A browser session must not finish what the app started.
      if (sessionId === null) {
        throw errors.UNAUTHORIZED({ data: { reason: "bearer_required" } });
      }
      // Before the value is opened: the attempt stays for a later try.
      if (!(await readAppIntegrationReturn(userId))) {
        throw errors.FORBIDDEN({ data: { reason: "app_return_unavailable" } });
      }
      const { enabledProviders, access } = await readAccess(userId);
      if (access !== "available") {
        throw errors.FORBIDDEN({ data: { reason: FORBIDDEN_REASONS[access] } });
      }

      const result = await completeAppConnection(
        userId,
        input.code,
        enabledProviders
      );
      if (result.kind === "connected") {
        return await readConnected(userId, result.provider, enabledProviders);
      }
      if (result.reason === "service_unavailable") {
        throw errors.UPSTREAM_ERROR();
      }
      throw errors.BAD_REQUEST({ data: { reason: result.reason } });
    }),

  connectWithToken: v1.me.integrations.connectWithToken
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      const { enabledProviders, access } = await readAccess(userId);
      if (access !== "available") {
        throw errors.FORBIDDEN({ data: { reason: FORBIDDEN_REASONS[access] } });
      }
      if (
        !(
          isIntegrationProviderId(input.provider) &&
          enabledProviders.has(input.provider) &&
          isTokenProvider(getIntegrationProvider(input.provider))
        )
      ) {
        throw errors.NOT_FOUND();
      }
      const limit = await checkIntegrationConnectRateLimit(userId);
      if (!limit.success) {
        throw errors.TOO_MANY_REQUESTS();
      }

      const { kind } = await connectWithToken(
        userId,
        input.provider,
        input.token
      );
      switch (kind) {
        case "connected":
          break;
        case "invalid_token":
          throw errors.BAD_REQUEST({ data: { reason: "invalid_token" } });
        case "not_configured":
          throw errors.NOT_FOUND();
        case "service_unavailable":
          throw errors.UPSTREAM_ERROR();
        default: {
          const unhandled: never = kind;
          throw new Error(`Unhandled result: ${unhandled}`);
        }
      }
      return await readConnected(userId, input.provider, enabledProviders);
    }),

  // Allowed while the feature is off: an access must always be endable.
  disconnect: v1.me.integrations.disconnect
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      if (!isIntegrationProviderId(input.provider)) {
        throw errors.NOT_FOUND();
      }
      await disconnectIntegration(context.principal.userId, input.provider);
    }),

  // No payment needed: what an account that has not paid misses counts too.
  request: v1.me.integrations.request
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      const enabledProviders = await readEnabledIntegrations(userId);
      if (enabledProviders.size === 0) {
        throw errors.FORBIDDEN({
          data: { reason: FORBIDDEN_REASONS.disabled },
        });
      }
      const { kind } = await requestIntegration({
        userId,
        serviceName: input.serviceName,
        isWithinLimit: async () =>
          (await checkIntegrationRequestRateLimit(userId)).success,
      });
      if (kind === "invalid_name") {
        throw errors.BAD_REQUEST();
      }
      if (kind === "rate_limited") {
        throw errors.TOO_MANY_REQUESTS();
      }
    }),

  actions: {
    get: v1.me.integrations.actions.get
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const action = isUuid(input.actionId)
          ? await getActionOfUser(context.principal.userId, input.actionId)
          : null;
        if (!action) {
          throw errors.NOT_FOUND();
        }

        return toIntegrationActionDto(action);
      }),

    decide: v1.me.integrations.actions.decide
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const { userId } = context.principal;
        // Declining needs no rights; making a change needs all of them.
        if (input.decision === "approve") {
          const proposed = isUuid(input.actionId)
            ? await getActionOfUser(userId, input.actionId)
            : null;
          if (!proposed) {
            throw errors.NOT_FOUND();
          }
          const enabledProviders = await readEnabledIntegrations(userId);
          const access = await getIntegrationAccess({
            userId,
            // The switch of the action's own service.
            isEnabled: enabledProviders.has(proposed.provider),
          });
          if (access !== "available") {
            throw errors.FORBIDDEN({
              data: { reason: FORBIDDEN_REASONS[access] },
            });
          }
        }
        const decide = async () => {
          try {
            return await decideIntegrationAction({
              userId,
              actionId: input.actionId,
              decision: input.decision,
              choice: input.choice,
              promptId: input.promptId,
            });
          } catch (error) {
            if (error instanceof InvalidChoiceError) {
              throw errors.BAD_REQUEST();
            }
            throw error;
          }
        };
        const action = isUuid(input.actionId) ? await decide() : null;
        if (!action) {
          throw errors.NOT_FOUND();
        }

        return toIntegrationActionDto(action);
      }),
  },
};
