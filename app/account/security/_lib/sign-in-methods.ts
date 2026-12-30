import type { SignInMethodsDto } from "@/client/shared/api/types";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/** The services this screen knows, in the order it draws them. */
export const SERVICE_PROVIDERS: readonly ExternalProviderId[] = [
  "yandex",
  "vk",
];

export type ServiceRowView = {
  provider: ExternalProviderId;
  isConnected: boolean;
  /** As the service reported it; null when it gave none. */
  email: string | null;
  /** Connected, and there is no other way in. */
  isLastMethod: boolean;
  /** Whether it can be connected now (again, after disconnecting). */
  isAvailable: boolean;
};

export type MethodsNote =
  | {
      kind: "last";
      provider: ExternalProviderId;
      other: ExternalProviderId | null;
    }
  | { kind: "add" }
  | { kind: "several" }
  | null;

export type MethodsView = {
  /** False leaves the screen as it was before the services. */
  isShown: boolean;
  hasPassword: boolean;
  services: ServiceRowView[];
  note: MethodsNote;
};

const buildNote = (services: ServiceRowView[]): MethodsNote => {
  const last = services.find((service) => service.isLastMethod);
  const addable = services.find((service) => !service.isConnected);

  if (last) {
    return {
      kind: "last",
      provider: last.provider,
      other: addable?.provider ?? null,
    };
  }
  if (addable) {
    return { kind: "add" };
  }

  return services.length > 0 ? { kind: "several" } : null;
};

/**
 * What the group of sign-in methods shows. A service the browser does not know
 * gets no row, but it still counts as a way in.
 */
export const buildMethodsView = (methods: SignInMethodsDto): MethodsView => {
  const waysIn = methods.services.length + (methods.hasPassword ? 1 : 0);

  const services = SERVICE_PROVIDERS.flatMap((provider): ServiceRowView[] => {
    const connected = methods.services.find(
      (service) => service.provider === provider
    );
    const isAvailable = methods.availableProviders.includes(provider);
    if (!(connected || isAvailable)) {
      return [];
    }

    return [
      {
        provider,
        isAvailable,
        isConnected: connected !== undefined,
        email: connected?.email ?? null,
        isLastMethod: connected !== undefined && waysIn <= 1,
      },
    ];
  });

  return {
    isShown: !methods.hasPassword || services.length > 0,
    hasPassword: methods.hasPassword,
    services,
    note: buildNote(services),
  };
};

/** The ways in that stay after `provider` is disconnected. */
export const listRemainingMethods = (
  { hasPassword, services }: MethodsView,
  provider: ExternalProviderId
): ("password" | ExternalProviderId)[] => [
  ...(hasPassword ? (["password"] as const) : []),
  ...services
    .filter((service) => service.isConnected && service.provider !== provider)
    .map((service) => service.provider),
];
