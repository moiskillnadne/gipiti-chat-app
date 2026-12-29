import type { ExternalService } from "@/server/modules/auth/external/external-service";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { vkService } from "@/server/modules/auth/external/vk";
import { yandexService } from "@/server/modules/auth/external/yandex";

export const EXTERNAL_SERVICES: Record<ExternalProviderId, ExternalService> = {
  yandex: yandexService,
  vk: vkService,
};
