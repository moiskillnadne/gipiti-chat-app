import {
  MAX_REQUEST_BODY_MEGABYTES,
  PUBLIC_API_ACCOUNT_LIMIT,
  PUBLIC_API_KEY_LIMIT,
} from "@/lib/api-docs/public-api-limits";
import {
  API_DEBT_LIMIT_MAJOR_UNITS,
  API_KEYS_MIN_PAID_MAJOR_UNITS,
  API_TURN_SLOT_LIMIT,
  API_USAGE_MARKUP,
} from "@/lib/billing/constants";
import { MAX_ACTIVE_API_KEYS } from "@/server/modules/api-keys/policy";

import { DEVELOPERS_DOCS_PATH, DEVELOPERS_PATH } from "./developers-config";

/**
 * Copy of the public developers section as plain data (no React), the way
 * `landing-content.ts` does it. The hub components and the Markdown view read
 * the same objects. Every number comes from the constant the code enforces, so
 * a change in the product changes the page.
 */

export type DevelopersLink = { label: string; href: string };

export type DevelopersFaqItem = { question: string; answer: string };

export type DevelopersCard = { title: string; text: string };

export type DevelopersStep = {
  title: string;
  text: string;
  /** An inline link shown after the text. */
  link?: DevelopersLink;
};

/** Where the keys are created (the page is behind the login). */
export const API_KEYS_PAGE_PATH = "/account/api-keys";

const REGISTER_PATH = "/register";

/** Section id of the price table in the public docs. */
export const DOCS_MODELS_ANCHOR = "docs-models-title";

/** The paid-in-total threshold for keys, as the amount in rubles. */
const thresholdText = String(API_KEYS_MIN_PAID_MAJOR_UNITS);

/** The markup the way a Russian text writes a decimal number: `1,5`. */
export const markupText = String(API_USAGE_MARKUP).replace(".", ",");

export const developersMetadata = {
  title: "API нейросетей в России: GPT, Claude, Gemini, DeepSeek | GIPITI",
  description:
    "OpenAI-совместимый API: один ключ для GPT, Claude, Gemini, Grok и DeepSeek. Оплата в рублях российской картой, цены за токены, лимит расходов на каждый ключ. Работает с Cursor, OpenCode и любым клиентом со своим Base URL.",
  path: DEVELOPERS_PATH,
  /** Shown as the last breadcrumb. */
  breadcrumbName: "API для разработчиков",
} as const;

export const developersDocsMetadata = {
  title: "Документация API: адрес, модели, цены в рублях, ошибки | GIPITI",
  description:
    "Как подключиться к API GIPITI: Base URL, формат ключа, примеры запросов, идентификаторы моделей с ценами за 1 млн токенов в рублях, лимиты и таблица ошибок.",
  path: DEVELOPERS_DOCS_PATH,
  breadcrumbName: "Документация",
} as const;

/** The name of the list of sections on the new docs page. */
export const developersDocsNavLabel = "Разделы документации";

export const developersHero = {
  eyebrow: "API для разработчиков",
  title:
    "API нейросетей в России: один ключ для GPT, Claude, Gemini и DeepSeek",
  lede: "OpenAI-совместимый API. Поменяйте Base URL и ключ, и ваш код, редактор или бот работают с GPT, Claude, Gemini, Grok и DeepSeek. Оплата в рублях с того же баланса, что и чат GIPITI.",
  primaryAction: { label: "Получить ключ", href: REGISTER_PATH },
  secondaryAction: { label: "Документация", href: DEVELOPERS_DOCS_PATH },
} as const;

export const developersStepsSection = {
  title: "Как начать",
  steps: [
    {
      title: "Зарегистрируйтесь и подтвердите почту",
      text: "Аккаунт один: и для чата, и для API.",
    },
    {
      title: `Пополните баланс от ${thresholdText} ₽`,
      text: `Ключи открываются, когда на аккаунт оплачено от ${thresholdText} ₽ в сумме: пополнением или подпиской. Пополнение остаётся на балансе и тратится на запросы.`,
    },
    {
      title: "Создайте ключ и подставьте адрес",
      text: "В разделе «API-ключи» создайте ключ вида sk-gipiti-…, укажите Base URL и идентификатор модели.",
      link: { label: "API-ключи", href: API_KEYS_PAGE_PATH },
    },
  ] satisfies DevelopersStep[],
} as const;

export const developersCodeSection = {
  title: "Тот же OpenAI SDK, другой адрес",
  lede: "Меняются две строки: адрес и ключ. Остальной код остаётся как есть.",
  curlTitle: "Пример запроса",
  sdkTitle: "OpenAI SDK для JavaScript",
} as const;

/**
 * Models shown as example prices, in this order. A test checks each id is
 * still a gateway model, so a retired one fails the build.
 */
export const FEATURED_PRICE_MODEL_IDS: readonly string[] = [
  "gpt-6.2-sol",
  "sonnet-5.5",
  "gemini-4-neon",
  "deepseek-v4.1-flash",
  "gpt-6-luna",
];

export const developersPricingSection = {
  title: "Цены в рублях, без абонентской платы за API",
  text: `Запрос стоит цену провайдера, умноженную на ${markupText}, в рублях по курсу на момент запроса. Деньги списываются после ответа, по фактическим токенам. Если провайдер не сообщил стоимость запроса, списывается сумма, зарезервированная под него. Отдельной подписки на API нет.`,
  columns: {
    model: "Модель",
    input: "Вход, за 1 млн токенов",
    output: "Выход, за 1 млн токенов",
  },
  caption: "Примеры цен",
  note: "Запросы с очень длинным контекстом стоят дороже. Суммы в рублях зависят от курса на момент запроса.",
  allModelsLink: {
    label: "Все модели и цены",
    href: `${DEVELOPERS_DOCS_PATH}#${DOCS_MODELS_ANCHOR}`,
  },
} as const;

export const developersDifferencesSection = {
  title: "Чем отличается",
  cards: [
    {
      title: "Один баланс с чатом",
      text: "API тратит тот же баланс, что и чат GIPITI. Не нужно заводить второй кошелёк и следить за двумя остатками.",
    },
    {
      title: "Лимит расходов на каждый ключ",
      text: `До ${MAX_ACTIVE_API_KEYS} ключей на аккаунт. Каждому можно задать лимит расходов в месяц и срок действия: когда лимит исчерпан, новые запросы по ключу отклоняются. Последний запрос может немного превысить лимит.`,
    },
    {
      title: "Ошибки понятным текстом",
      text: "У каждой ошибки есть код и объяснение на русском и английском. Для чат-клиентов, которые не показывают ошибки API, причину отказа можно получать прямо в ответе модели.",
    },
    {
      title: "Открытые цены и ограничения",
      text: "Цены за 1 млн токенов по каждой модели и список того, чего API не умеет, видны в документации до регистрации.",
    },
    {
      title: "Потоковые ответы, инструменты, рассуждения",
      text: "Работают stream, вызов функций, изображения на входе и режим рассуждений. Доступны /chat/completions и /responses.",
    },
  ] satisfies DevelopersCard[],
} as const;

export const developersClientsSection = {
  title: "Где работает",
  text: "Подходит любому клиенту, где можно указать свой Base URL и ключ в формате OpenAI: Cursor, OpenCode, Cline, Open WebUI, n8n, боты и собственные скрипты на OpenAI SDK.",
  note: "Для Cursor есть отдельный адрес, он указан в документации.",
} as const;

export const developersGuidesSection = {
  title: "Инструкции по подключению",
} as const;

/** What the API does not do. Also rendered as a card in the public docs. */
export const developersUnsupportedSection = {
  title: "Чего API не умеет",
  items: [
    "Только текстовые модели: генерации изображений и видео через API нет.",
    "Файлы во входных данных (PDF, документы) не принимаются. Изображения на входе работают.",
    "Нет эмбеддингов (/v1/embeddings).",
    "Нет формата Anthropic Messages (/v1/messages), поэтому Claude Code напрямую не подключается. Модели Claude доступны в формате OpenAI.",
    "Ключ нельзя использовать из браузера: CORS закрыт намеренно, чтобы ключ не оказался в коде страницы.",
    `Лимиты: ${PUBLIC_API_KEY_LIMIT} запросов в минуту на ключ, ${PUBLIC_API_ACCOUNT_LIMIT} на аккаунт, до ${API_TURN_SLOT_LIMIT} запросов одновременно, тело запроса до ${MAX_REQUEST_BODY_MEGABYTES} МБ.`,
  ],
} as const;

export const developersFaqTitle = "Частые вопросы";

export const developersFaqItems: readonly DevelopersFaqItem[] = [
  {
    question: "Нужен ли VPN, чтобы пользоваться API?",
    answer:
      "Нет. Провайдеры получают запросы от GIPITI, а не с вашего адреса, поэтому их региональные ограничения вас не касаются.",
  },
  {
    question: "Как оплатить API из России?",
    answer:
      "Российской банковской картой в рублях: пополните баланс в личном кабинете. Зарубежная карта не нужна.",
  },
  {
    question: "Сколько стоит API?",
    answer: `Вы платите за токены: цена провайдера, умноженная на ${markupText}, в рублях по курсу на момент запроса. Абонентской платы за API нет. Цены по каждой модели есть в документации.`,
  },
  {
    question: "Какие модели доступны?",
    answer:
      "Текстовые модели OpenAI (GPT), Anthropic (Claude), Google (Gemini), xAI (Grok), DeepSeek, Qwen, Kimi, Mistral и другие. Актуальный список с идентификаторами есть в документации и в ответе GET /models.",
  },
  {
    question: "Подойдёт ли мой код для OpenAI?",
    answer:
      "Да, если он использует Chat Completions или Responses API. Замените base_url на адрес GIPITI, а ключ на sk-gipiti-…; остальное менять не нужно.",
  },
  {
    question: "Можно ли подключить Claude Code?",
    answer:
      "Пока нет: Claude Code использует формат Anthropic Messages, которого в API нет. Модели Claude работают в клиентах с форматом OpenAI: Cursor, OpenCode, Cline.",
  },
  {
    question: "Что будет, если на балансе закончатся деньги?",
    answer: `Новый запрос получит ошибку 402 insufficient_balance с суммой, которой не хватает. Ключ не блокируется: после пополнения он работает снова. Если запрос оказался дороже остатка, при активной подписке баланс может уйти в минус, не больше чем на ${API_DEBT_LIMIT_MAJOR_UNITS} ₽; долг гасится следующим пополнением или продлением подписки.`,
  },
  {
    question: "Нужна ли подписка GIPITI для API?",
    answer: `Нет. Достаточно, чтобы на аккаунт было оплачено от ${thresholdText} ₽ в сумме: пополнением или подпиской.`,
  },
  {
    question: "Сохраняете ли вы тексты запросов?",
    answer:
      "Тексты запросов и ответов API не записываются в наши журналы. Мы храним служебные данные: модель, время, число токенов и стоимость. Запросы передаются провайдерам моделей через Vercel AI Gateway; они обрабатывают их по своим правилам.",
  },
];

export const developersCtaSection = {
  title: "Создайте ключ за пару минут",
  text: `Регистрация, пополнение от ${thresholdText} ₽, ключ. Дальше работает ваш обычный код для OpenAI.`,
  primaryAction: developersHero.primaryAction,
  secondaryAction: developersHero.secondaryAction,
} as const;

/** The whole page's internal links, for the link test and the Markdown view. */
export const developersInternalHrefs: readonly string[] = [
  developersHero.primaryAction.href,
  developersHero.secondaryAction.href,
  API_KEYS_PAGE_PATH,
  developersPricingSection.allModelsLink.href,
];
