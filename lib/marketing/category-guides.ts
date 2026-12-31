/**
 * Longer text under the list of a category page, for the categories that have
 * too few models to say much by themselves. Shared by both versions of the page
 * and its Markdown view. Every statement repeats one already made in the catalog
 * or on a model's landing.
 */

import { getModelLandingByModelId } from "./model-landings";
import { type CatalogCategory, catalogModels } from "./models-catalog";

type GuideModelNote = {
  modelId: string;
  note: string;
};

export type CategoryGuide = {
  tasksTitle: string;
  tasksLead: string;
  tasks: readonly string[];
  modelsTitle: string;
  models: readonly GuideModelNote[];
  modelsNote: string;
};

export type GuideModelLink = {
  name: string;
  href: string;
  note: string;
};

const codeGuide: CategoryGuide = {
  tasksTitle: "Что можно делать с кодом в чате",
  tasksLead:
    "Вставьте код прямо в сообщение и опишите задачу на русском. Файлы JavaScript, TypeScript, HTML, CSS и JSON можно прикрепить. Модели пишут и на Python, Go, Java, C#, PHP, Swift, SQL и других языках, а объясняют на русском.",
  tasks: [
    "Написать функцию или модуль по описанию задачи.",
    "Найти причину бага: опишите симптом — модель пройдёт по логике и предложит исправление.",
    "Отрефакторить код и покрыть его тестами.",
    "Разобраться в чужом коде: модель объяснит, что происходит в файле и как его менять.",
    "Составить SQL-запрос или скрипт на Python и объяснить, как он работает.",
  ],
  modelsTitle: "Какую модель выбрать для кода",
  models: [
    {
      modelId: "gpt-codex-5.3",
      note: "специализированная модель OpenAI: генерация, рефакторинг и отладка кода.",
    },
    {
      modelId: "gpt-6.3-astra",
      note: "для сложного кода: проверяет свою работу.",
    },
    { modelId: "opus-5.6", note: "долгие агентные задачи по коду." },
    { modelId: "sonnet-5.6", note: "повседневный код." },
    {
      modelId: "grok-4.7",
      note: "многочасовые задачи по коду с самопроверкой результата.",
    },
    { modelId: "qwen4-max", note: "сложный код и фронтенд." },
  ],
  modelsNote:
    "Модель выбирают в начале чата. Захотите другую — выберите её в списке, и откроется новый чат.",
};

const categoryGuides: Partial<Record<CatalogCategory, CategoryGuide>> = {
  code: codeGuide,
};

export const getCategoryGuide = (
  category: CatalogCategory
): CategoryGuide | undefined => categoryGuides[category];

/** The guide's models with their names and landing pages, from the catalog. */
export const getGuideModelLinks = (guide: CategoryGuide): GuideModelLink[] =>
  guide.models.flatMap(({ modelId, note }) => {
    const model = catalogModels.find((entry) => entry.modelId === modelId);
    const landing = getModelLandingByModelId(modelId);

    return model && landing
      ? [{ name: model.name, href: `/models/${landing.slug}`, note }]
      : [];
  });
