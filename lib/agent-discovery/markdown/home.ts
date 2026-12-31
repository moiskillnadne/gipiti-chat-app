import { HOME_DESCRIPTION, HOME_TITLE } from "@/lib/marketing/home-metadata";
import {
  homeBenefits,
  homeFaqItems,
  homeFeatures,
  NEW_USER_BONUS_BREAKDOWN_RU,
  NEW_USER_BONUS_UP_TO_RU,
  pricingFeatures,
  SUBSCRIPTION_NO_ROLLOVER_RU,
  SUBSCRIPTION_PRICE_RUB,
  TOPUP_STORAGE_RU,
} from "@/lib/marketing/landing-content";
import {
  catalogSections,
  getModelsByCategory,
} from "@/lib/marketing/models-catalog";

import { absoluteUrl } from "../constants";

/**
 * Markdown representation of `/`, served when the request asks for
 * `Accept: text/markdown`.
 *
 * Everything here is generated from the same modules the React sections render,
 * so the two views cannot drift.
 */

const INTRO = [
  "GIPITI (Джипити, Гипити) — российская платформа-агрегатор нейросетей: доступ к 70+ AI-моделям",
  "от 18 провайдеров (OpenAI, Google, Anthropic, xAI, Meta, DeepSeek, Alibaba, Moonshot AI,",
  "Mistral AI, Z.ai, MiniMax, Xiaomi, Perplexity, Microsoft, Kling AI, ByteDance, BFL, Recraft)",
  "в одном чате. Работает без VPN, интерфейс на русском языке,",
  "оплата российскими картами в рублях.",
].join(" ");

const buildFeatures = (): string[] => [
  "## Возможности платформы",
  "",
  ...homeFeatures.map(
    (feature) => `- **${feature.title}** — ${feature.description}`
  ),
];

const buildBenefits = (): string[] => [
  "## Чем GIPITI отличается",
  "",
  ...homeBenefits.map(
    (benefit) => `- **${benefit.title}** — ${benefit.description}`
  ),
];

const buildCatalog = (): string[] => [
  "## Доступные модели",
  "",
  `Полный каталог: ${absoluteUrl("/models")}`,
  "",
  ...catalogSections.flatMap((section) => {
    const models = getModelsByCategory(section.id);

    return [
      `### ${section.heading}`,
      "",
      section.intro,
      "",
      ...models.map(
        (model) =>
          `- **${model.name}** (${model.vendor}) — ${model.description}`
      ),
      "",
      `Подробнее: ${absoluteUrl(`/models/${section.slug}`)}`,
      "",
    ];
  }),
];

const buildPricing = (): string[] => [
  "## Тариф",
  "",
  `**${SUBSCRIPTION_PRICE_RUB} ₽ в месяц.** Подписка зачисляет ${SUBSCRIPTION_PRICE_RUB} ₽ на баланс каждый месяц;`,
  `баланс расходуется на запросы к моделям. ${SUBSCRIPTION_NO_ROLLOVER_RU} ${TOPUP_STORAGE_RU}`,
  `Новым пользователям мы дарим ${NEW_USER_BONUS_UP_TO_RU} на баланс:`,
  `${NEW_USER_BONUS_BREAKDOWN_RU}.`,
  "Этого достаточно, чтобы попробовать все функции без оплаты.",
  "",
  "В подписку входит:",
  "",
  ...pricingFeatures.map((feature) => `- ${feature}`),
];

const buildFaq = (): string[] => [
  "## Частые вопросы",
  "",
  ...homeFaqItems.flatMap((item) => [
    `### ${item.question}`,
    "",
    item.answer,
    "",
  ]),
];

const buildLinks = (): string[] => [
  "## Разделы сайта",
  "",
  `- Каталог моделей: ${absoluteUrl("/models")}`,
  `- Блог: ${absoluteUrl("/blog")}`,
  `- Вход: ${absoluteUrl("/login")}`,
  `- Регистрация: ${absoluteUrl("/register")}`,
  `- Публичная оферта: ${absoluteUrl("/legal/offer")}`,
  `- Политика конфиденциальности: ${absoluteUrl("/legal/privacy")}`,
  `- Поддержка: ${absoluteUrl("/legal/support")}`,
];

export const buildHomeMarkdown = (): string =>
  [
    `# ${HOME_TITLE}`,
    "",
    HOME_DESCRIPTION,
    "",
    INTRO,
    "",
    `Сайт: ${absoluteUrl("/")}`,
    "",
    ...buildFeatures(),
    "",
    ...buildBenefits(),
    "",
    ...buildCatalog(),
    ...buildPricing(),
    "",
    ...buildFaq(),
    ...buildLinks(),
    "",
  ].join("\n");
