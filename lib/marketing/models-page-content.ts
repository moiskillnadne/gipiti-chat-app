/**
 * Copy of the pages under /models that belongs to no model, shared by the old
 * and the new version of each page.
 */

import { NEW_USER_BONUS_TERMS_RU } from "./landing-content";
import { catalogModelCountFloor, pluralizeModels } from "./models-catalog";

export const modelsCrumb = "Модели";

export const modelsCatalogContent = {
  badge: `${catalogModelCountFloor}+ моделей в одной подписке`,
  h1Top: "Все нейросети —",
  h1Gradient: "в одном чате на русском",
  lead: "GPT, Claude, Gemini, Grok и модели генерации изображений и видео — без VPN, с оплатой российскими картами. Переключайтесь между моделями в один клик.",
  sectionsNavLabel: "Разделы каталога",
  allInSection: "Все модели раздела",
  otherSections: "Другие разделы каталога",
  sectionBadge: (count: number): string =>
    `${pluralizeModels(count)} в подписке`,
};

/** Controls that only the new catalog has. */
export const modelsSearchContent = {
  label: "Найти модель",
  placeholder: "ChatGPT, Claude, Kling",
  nothingFound: "Такой модели нет. Проверьте название или выберите тип выше.",
  showMore: "Показать ещё",
};

export const modelsCtaContent = {
  title: "Одна подписка — все модели",
  lead: `Дарим ${NEW_USER_BONUS_TERMS_RU} — попробуйте любую модель. Карта не нужна.`,
  note: "Без VPN · Оплата в рублях · Отмена в любой момент",
};

export const modelLandingContent = {
  proof: "Более 500 пользователей уже используют GIPITI",
  benefitsTitle: (name: string): string => `Почему выбирают ${name}`,
  stepsTitle: (name: string): string => `Как начать работу с ${name}`,
  audienceTitle: (name: string): string => `Кому подойдёт ${name}`,
  faqTitle: (name: string): string => `Вопросы о ${name}`,
  otherTitle: "Другие модели в GIPITI",
  otherSub:
    "Все 30+ моделей доступны в одной подписке — переключайтесь в один клик",
  ctaTitle: (name: string): string => `Попробуйте ${name} бесплатно`,
  ctaLead: `Дарим ${NEW_USER_BONUS_TERMS_RU} — хватит на первые вопросы. Карта не нужна.`,
};
