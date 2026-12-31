import { MAX_SOURCE_IMAGES } from "@/lib/ai/chat-images";
import {
  mediaHistoryFaq,
  promptLanguageFaq,
} from "@/lib/marketing/model-landings/media-shared";
import { priceFaq, vpnFaq } from "@/lib/marketing/model-landings/shared";
import { TASK_LANDING_PATHS } from "@/lib/marketing/task-landing-links";

import { getTaskSample } from "./samples";
import { BONUS_SENTENCE, MAX_FILE_MEGABYTES, signUpStep } from "./shared";
import type { TaskLanding, TaskPair } from "./types";

const sofaEdit: TaskPair = {
  title: "Заменить диван на фото комнаты",
  source: getTaskSample("flux-3-image", "living-room").sample,
  result: getTaskSample("flux-3-image", "green-sofa"),
};

export const photoTaskLanding: TaskLanding = {
  id: "photo",
  path: TASK_LANDING_PATHS.photo,
  updatedAt: "2026-12-31",
  name: "Нейросеть для фото",
  teaser: "Создать картинку или изменить свой снимок",
  metaTitle: "Нейросеть для фото: создать и изменить по описанию | GIPITI",
  metaDescription:
    "Нейросеть для фото в GIPITI: создаёт картинки по описанию на русском и правит ваши снимки в чате. Есть бонус новым пользователям, карта не нужна.",
  h1: "Нейросеть для фото: создать и изменить снимок по описанию",
  lead: `Опишите словами, что нужно, и получите картинку. Или прикрепите своё фото и напишите, что в нём поменять: фон, цвет, предмет в кадре. ${BONUS_SENTENCE}`,
  ctaLabel: "Создать картинку",
  heroMedia: { kind: "pair", pair: sofaEdit },
  steps: [
    signUpStep,
    {
      title: "Выберите модель и опишите задачу",
      text: `Для новой картинки хватит описания на русском. Чтобы изменить снимок, прикрепите до ${MAX_SOURCE_IMAGES} фото и напишите, что сделать.`,
    },
    {
      title: "Скачайте или попросите правку",
      text: "Картинка появится прямо в чате. Если что-то не так, напишите, что поменять, там же.",
    },
  ],
  examples: {
    title: "Что получается",
    lead: "Настоящие результаты моделей из GIPITI и запросы, по которым они сделаны.",
    pairs: [],
    results: [
      getTaskSample("nano-banana-3", "mountain-lake-cabin"),
      getTaskSample("seedream-5-5", "jazz-poster"),
      getTaskSample("gpt-image-2-6-flare", "pancakes"),
    ],
    requests: [],
  },
  benefitsTitle: "Что важно знать",
  benefits: [
    {
      title: "Новые картинки по описанию",
      text: "Иллюстрации, афиши, кадры для соцсетей и карточек товара. Формат кадра выбирается в настройках модели.",
    },
    {
      title: "Правка своих фото",
      text: `Замените фон или предмет, перекрасьте стену, объедините несколько снимков: в одно сообщение помещается до ${MAX_SOURCE_IMAGES} фото.`,
    },
    {
      title: "Форматы файлов",
      text: `Можно прикрепить JPEG, PNG или WebP, каждый файл до ${MAX_FILE_MEGABYTES}\u00a0МБ.`,
    },
    {
      title: "Правки в том же чате",
      text: "Напишите, что поменять: модель возьмёт за основу последнюю картинку диалога. Для совсем новой картинки откройте новый чат.",
    },
  ],
  modelsTitle: "Модели для картинок",
  modelsLead:
    "Все они рисуют по описанию и правят фото. Есть и Нано Банана от Google, и GPT Image от OpenAI.",
  models: [
    { slug: "nano-banana-3", note: "Рисует и правит ваши фото, до 4K" },
    { slug: "gpt-image-2-6-flare", note: "Посты и карточки товара" },
    { slug: "seedream-5-5", note: "Афиши с надписями на русском" },
    { slug: "flux-3-1-image", note: "Фотореализм и портреты" },
  ],
  catalogHref: "/models/image-generation",
  price: {
    lead: "Каждая картинка списывает свою цену с баланса. Если генерация не получилась, деньги не списываются. Без активной подписки на картинках стоит знак GIPITI.",
    rows: ["nano-banana", "gpt-image"],
  },
  faq: [
    {
      question: "Можно ли изменить своё фото?",
      answer: `Да. Прикрепите снимок в JPEG, PNG или WebP до ${MAX_FILE_MEGABYTES}\u00a0МБ и напишите, что поменять. За один раз можно взять до ${MAX_SOURCE_IMAGES} фото, например чтобы собрать людей или предметы в один кадр.`,
    },
    {
      question: "Сохранится ли лицо и мелкие детали?",
      answer:
        "Не всегда. Модель рисует картинку заново, поэтому лицо, надписи и мелкие детали могут измениться. Напишите в запросе, что оставить как есть, и проверьте результат перед публикацией.",
    },
    {
      question: "Будет ли на картинке водяной знак?",
      answer:
        "Без активной подписки в углу созданной картинки стоит полупрозрачный знак GIPITI, в том числе когда вы тратите бонус или пополнения. С подпиской картинки приходят без него.",
    },
    mediaHistoryFaq,
    promptLanguageFaq,
    priceFaq,
    vpnFaq,
  ],
  finalTitle: "Попробуйте на своём фото",
};
