import {
  buildCurlSnippet,
  buildSdkSnippet,
} from "@/lib/api-docs/code-snippets";
import { deriveCursorBaseUrl } from "@/lib/api-docs/cursor-base-url";
import { ERROR_ROWS } from "@/lib/api-docs/error-rows";
import {
  API_KEYS_MIN_PAID_MAJOR_UNITS,
  RUB_MINOR_UNITS,
} from "@/lib/billing/constants";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/server-translate";
import {
  DEVELOPERS_DOCS_PATH,
  DEVELOPERS_PATH,
} from "@/lib/marketing/developers-config";
import {
  API_KEYS_PAGE_PATH,
  developersClientsSection,
  developersCodeSection,
  developersCtaSection,
  developersDifferencesSection,
  developersFaqItems,
  developersFaqTitle,
  developersHero,
  developersPricingSection,
  developersStepsSection,
  developersUnsupportedSection,
  FEATURED_PRICE_MODEL_IDS,
} from "@/lib/marketing/developers-content";
import { pickSampleModelId } from "@/lib/marketing/developers-prices";
import { toApiModelListDto } from "@/server/api/v1/_mappers/api-model";
import { getPublicApiBaseUrl } from "@/server/modules/api-keys/get-public-api-base-url";
import { listPublicModelPrices } from "@/server/modules/public-api/list-public-model-prices";

import { absoluteUrl } from "../constants";

type PriceRow = {
  id: string;
  name: string;
  inputPerMillionMinor: number | null;
  outputPerMillionMinor: number | null;
};

/** The shape `pickSampleModelId` reads; only the id matters there. */
const toModelStub = (row: PriceRow) => ({
  id: row.id,
  name: row.name,
  provider: null,
  inputPricePerMillion: null,
  outputPricePerMillion: null,
});

const MISSING_PRICE = "—";

/**
 * The price rows in rubles, or `null` when they cannot be read. Without a
 * database configured nothing is queried (a build in a fresh checkout).
 */
const readPriceRows = async (): Promise<PriceRow[] | null> => {
  if (!process.env.POSTGRES_URL) {
    return null;
  }

  try {
    const priceList = await listPublicModelPrices();
    if (!priceList || priceList.currencyCode === null) {
      return null;
    }
    const resolveText = await getTranslations("modelList");
    const { items } = toApiModelListDto(priceList, resolveText);

    return items.map((item) => ({
      id: item.id,
      name: item.name,
      inputPerMillionMinor: item.inputPricePerMillion?.amountMinor ?? null,
      outputPerMillionMinor: item.outputPricePerMillion?.amountMinor ?? null,
    }));
  } catch (error) {
    console.error("[agent-markdown] Could not read the model prices", error);

    return null;
  }
};

const formatRubles = (amountMinor: number | null): string =>
  amountMinor === null
    ? MISSING_PRICE
    : formatCurrency(amountMinor, "RUB", RUB_MINOR_UNITS);

const fence = (code: string): string[] => ["```", code, "```", ""];

/** Markdown for `/developers`, from the same data the page renders. */
export const buildDevelopersMarkdown = async (): Promise<string> => {
  const rows = await readPriceRows();
  const baseUrl = getPublicApiBaseUrl();
  const sampleModelId = pickSampleModelId(
    rows?.map(toModelStub) ?? null,
    FEATURED_PRICE_MODEL_IDS
  );
  const featuredRows = rows
    ? FEATURED_PRICE_MODEL_IDS.flatMap((modelId) => {
        const row = rows.find((candidate) => candidate.id === modelId);

        return row ? [row] : [];
      })
    : [];

  return [
    `# ${developersHero.title}`,
    "",
    developersHero.lede,
    "",
    `Страница: ${absoluteUrl(DEVELOPERS_PATH)}`,
    `Документация: ${absoluteUrl(DEVELOPERS_DOCS_PATH)}`,
    "",
    `## ${developersStepsSection.title}`,
    "",
    ...developersStepsSection.steps.map(
      (step, index) => `${index + 1}. **${step.title}.** ${step.text}`
    ),
    `   Страница ключей: ${absoluteUrl(API_KEYS_PAGE_PATH)}`,
    "",
    `## ${developersCodeSection.title}`,
    "",
    developersCodeSection.lede,
    "",
    `### ${developersCodeSection.curlTitle}`,
    "",
    ...fence(buildCurlSnippet(baseUrl, sampleModelId)),
    `### ${developersCodeSection.sdkTitle}`,
    "",
    ...fence(buildSdkSnippet(baseUrl, sampleModelId)),
    `## ${developersPricingSection.title}`,
    "",
    developersPricingSection.text,
    "",
    ...(featuredRows.length > 0
      ? [
          `| ${developersPricingSection.columns.model} | Идентификатор | ${developersPricingSection.columns.input} | ${developersPricingSection.columns.output} |`,
          "| --- | --- | --- | --- |",
          ...featuredRows.map(
            (row) =>
              `| ${row.name} | \`${row.id}\` | ${formatRubles(
                row.inputPerMillionMinor
              )} | ${formatRubles(row.outputPerMillionMinor)} |`
          ),
          "",
        ]
      : []),
    `${developersPricingSection.note} Все модели и цены: ${absoluteUrl(
      developersPricingSection.allModelsLink.href
    )}`,
    "",
    `## ${developersDifferencesSection.title}`,
    "",
    ...developersDifferencesSection.cards.map(
      (card) => `- **${card.title}.** ${card.text}`
    ),
    "",
    `## ${developersClientsSection.title}`,
    "",
    developersClientsSection.text,
    "",
    developersClientsSection.note,
    "",
    `## ${developersUnsupportedSection.title}`,
    "",
    ...developersUnsupportedSection.items.map((item) => `- ${item}`),
    "",
    `## ${developersFaqTitle}`,
    "",
    ...developersFaqItems.flatMap((item) => [
      `### ${item.question}`,
      "",
      item.answer,
      "",
    ]),
    `## ${developersCtaSection.title}`,
    "",
    developersCtaSection.text,
    "",
  ].join("\n");
};

/** Markdown for `/developers/docs`; the price table is included when it can be read. */
export const buildDevelopersDocsMarkdown = async (): Promise<string> => {
  const rows = await readPriceRows();
  const baseUrl = getPublicApiBaseUrl();
  const sampleModelId = pickSampleModelId(
    rows?.map(toModelStub) ?? null,
    FEATURED_PRICE_MODEL_IDS
  );
  const tErrors = await getTranslations("apiKeys.docs.errors.rows");
  const requiredText = formatCurrency(
    majorToMinorUnits(API_KEYS_MIN_PAID_MAJOR_UNITS, RUB_MINOR_UNITS),
    "RUB",
    RUB_MINOR_UNITS
  );

  return [
    "# Документация API GIPITI",
    "",
    `Страница: ${absoluteUrl(DEVELOPERS_DOCS_PATH)}`,
    `Обзор для разработчиков: ${absoluteUrl(DEVELOPERS_PATH)}`,
    "",
    "## Адрес и ключ",
    "",
    `- Base URL: \`${baseUrl}\``,
    `- Base URL для Cursor: \`${deriveCursorBaseUrl(baseUrl)}\``,
    "- API Key: ключ вида `sk-gipiti-…`, заголовок `Authorization: Bearer <ключ>`",
    `- Ключи создаются на странице ${absoluteUrl(API_KEYS_PAGE_PATH)}`,
    "- Эндпоинты: `GET /models`, `POST /chat/completions`, `POST /responses`",
    "",
    `### ${developersCodeSection.curlTitle}`,
    "",
    ...fence(buildCurlSnippet(baseUrl, sampleModelId)),
    `### ${developersCodeSection.sdkTitle}`,
    "",
    ...fence(buildSdkSnippet(baseUrl, sampleModelId)),
    `## ${developersUnsupportedSection.title}`,
    "",
    ...developersUnsupportedSection.items.map((item) => `- ${item}`),
    "",
    "## Модели и цены за 1 млн токенов",
    "",
    ...(rows
      ? [
          "| Идентификатор | Вход | Выход |",
          "| --- | --- | --- |",
          ...rows.map(
            (row) =>
              `| \`${row.id}\` | ${formatRubles(
                row.inputPerMillionMinor
              )} | ${formatRubles(row.outputPerMillionMinor)} |`
          ),
          "",
          developersPricingSection.note,
        ]
      : [
          "Цены временно недоступны. Актуальная таблица на странице:",
          absoluteUrl(`${DEVELOPERS_DOCS_PATH}#docs-models-title`),
        ]),
    "",
    "## Ошибки",
    "",
    "| HTTP | Код | Что делать |",
    "| --- | --- | --- |",
    ...ERROR_ROWS.map(
      (row) =>
        `| ${row.status} | ${row.code ? `\`${row.code}\`` : MISSING_PRICE} | ${tErrors(
          row.messageKey,
          { required: requiredText }
        )} |`
    ),
    "",
  ].join("\n");
};
