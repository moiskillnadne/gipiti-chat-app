import type { LifecycleEmailKind } from "./types";

type SiteUrlParams = {
  appUrl: string;
  path: string;
  kind: LifecycleEmailKind;
  query?: Record<string, string>;
};

/** A link to our site, marked with the letter it came from. */
export const buildSiteUrl = ({
  appUrl,
  path,
  kind,
  query = {},
}: SiteUrlParams): string => {
  const search = new URLSearchParams({
    ...query,
    utm_source: "email",
    utm_campaign: kind,
  });

  return `${appUrl}${path}?${search}`;
};

export type ChatRequest = {
  /** A model id of the picker (`pickableChatModels`). */
  model: string;
  prefill: string;
};

/** The requests that letters open the chat with. */
export const CHAT_REQUESTS = {
  contract: {
    model: "sonnet-5.5",
    prefill:
      "Прочитай договор и выпиши пункты, на которых я могу потерять деньги",
  },
  poster: {
    model: "nano-banana-3",
    prefill:
      "Постер крафтового лимонада, жёлтый фон, крупный заголовок «Свежее лето»",
  },
  passport: {
    model: "sonnet-5.5",
    prefill: "Что нужно для загранпаспорта на 10 лет?",
  },
  presentation: {
    model: "sonnet-5.5",
    prefill:
      "Собери презентацию на 6 слайдов: зачем небольшой кофейне программа лояльности",
  },
  translation: {
    model: "gpt-6-luna",
    prefill: "Переведи это письмо на английский и сделай его вежливее: ",
  },
  clip: {
    model: "kling-4.5",
    prefill: "Камера медленно объезжает флакон, блики скользят по стеклу",
  },
  sofa: {
    model: "nano-banana-3",
    prefill: "Поставь диван с первого фото в комнату со второго",
  },
} satisfies Record<string, ChatRequest>;

export const buildChatUrl = (
  appUrl: string,
  request: ChatRequest,
  kind: LifecycleEmailKind
): string =>
  buildSiteUrl({
    appUrl,
    path: "/chat",
    kind,
    query: { model: request.model, prefill: request.prefill },
  });
