/** The services a visitor can sign in with besides email and password. */
export const EXTERNAL_PROVIDER_IDS = ["yandex", "vk"] as const;

export type ExternalProviderId = (typeof EXTERNAL_PROVIDER_IDS)[number];
