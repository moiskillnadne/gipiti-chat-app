import { mediaHistoryFaq } from "@/lib/marketing/model-landings/media-shared";
import { priceFaq, vpnFaq } from "@/lib/marketing/model-landings/shared";
import { TASK_LANDING_PATHS } from "@/lib/marketing/task-landing-links";

import { getTaskSample, toRetiredTaskSample } from "./samples";
import { BONUS_SENTENCE, MAX_FILE_MEGABYTES, signUpStep } from "./shared";
import type { TaskLanding, TaskPair } from "./types";

const perfume: TaskPair = {
  title: "Облёт камеры вокруг товара",
  source: getTaskSample("meta-muse-image-2-0", "perfume-marble-edit").sample,
  result: toRetiredTaskSample(
    "kling-4-5",
    {
      src: "/images/model-landings/kling-4-5/perfume-orbit.webp",
      alt: "Кадр из ролика: стеклянный флакон духов в каплях воды стоит на белом мраморе рядом с веточкой лаванды на тёмном фоне",
      width: 640,
      height: 640,
      video: {
        src: "/videos/model-landings/kling-4-5/perfume-orbit.mp4",
        type: "video/mp4",
      },
    },
    "Камера медленно объезжает флакон, блики скользят по стеклу"
  ),
};

const poster: TaskPair = {
  title: "Ожившая афиша",
  source: getTaskSample("meta-muse-image-2-0", "cinema-poster").sample,
  result: toRetiredTaskSample(
    "meta-muse-video-2-0",
    {
      src: "/images/model-landings/meta-muse-video-2-0/poster-alive.webp",
      alt: "Кадр из ролика: ретро-афиша «КИНО ПОД ЗВЁЗДАМИ», над двором горят гирлянды, зрители смотрят фильм на экране в луче проектора",
      width: 720,
      height: 960,
      video: {
        src: "/videos/model-landings/meta-muse-video-2-0/poster-alive.mp4",
        type: "video/mp4",
      },
    },
    "Оживи афишу: мерцают гирлянды, дрожит луч проектора"
  ),
};

const cafe: TaskPair = {
  title: "Движение в интерьере",
  source: getTaskSample("meta-muse-image-2-0", "scandinavian-cafe").sample,
  result: toRetiredTaskSample(
    "seedance-2-6",
    {
      src: "/images/model-landings/seedance-2-6/cafe-photo-alive.webp",
      alt: "Кадр из ролика: светлая кофейня с деревянными столиками и растениями, на полу солнечные блики, на переднем плане чашка кофе",
      width: 1280,
      height: 720,
      video: {
        src: "/videos/model-landings/seedance-2-6/cafe-photo-alive.mp4",
        type: "video/mp4",
      },
    },
    "Оживи фото: солнечные блики движутся по полу, за окном качаются деревья, над чашкой поднимается пар"
  ),
};

export const animateTaskLanding: TaskLanding = {
  id: "animate",
  path: TASK_LANDING_PATHS.animate,
  updatedAt: "2026-12-31",
  name: "Оживление фото",
  teaser: "Превратить снимок в короткое видео",
  metaTitle: "Нейросеть для оживления фото: видео из снимка | GIPITI",
  metaDescription:
    "Нейросеть для оживления фото в GIPITI: прикрепите снимок, опишите движение и получите короткое видео. Есть бонус новым пользователям, карта не нужна.",
  h1: "Нейросеть для оживления фото: видео из одного снимка",
  lead: `Прикрепите фото, напишите, что в нём должно двигаться, и получите короткий ролик, который можно скачать. ${BONUS_SENTENCE}`,
  ctaLabel: "Оживить фото",
  heroMedia: { kind: "pair", pair: perfume },
  steps: [
    signUpStep,
    {
      title: "Прикрепите фото и опишите движение",
      text: "Выберите видеомодель, которая принимает картинку, приложите один снимок и напишите, что происходит: куда движется камера, что колышется, что слышно.",
    },
    {
      title: "Скачайте ролик",
      text: "Видео появится в чате: ждать от минуты до нескольких минут, иногда быстрее, в зависимости от модели.",
    },
  ],
  examples: {
    title: "Из картинки в видео",
    lead: "Исходные картинки этих примеров тоже созданы нейросетью. Ролики на странице идут без звука.",
    pairs: [poster, cafe],
    results: [],
    requests: [],
  },
  benefitsTitle: "Что важно знать",
  benefits: [
    {
      title: "Один снимок на ролик",
      text: `JPEG, PNG или WebP до ${MAX_FILE_MEGABYTES}\u00a0МБ. Если прикрепить несколько, в ролик пойдёт первый.`,
    },
    {
      title: "Короткое видео",
      text: "От 4 до 12 секунд: набор длительностей у каждой модели свой и выбирается в настройках.",
    },
    {
      title: "Формат кадра",
      text: "Большинство моделей повторяют пропорции фото. У Meta Muse Video формат выбирается в настройках, а Veo делает только горизонтальные (16:9) или вертикальные (9:16) ролики.",
    },
    {
      title: "Звук",
      text: "Kling 4.5, Seedance 2.6 и Meta Muse Video 2.0 создают звук вместе с картинкой: напишите в запросе, что должно быть слышно.",
    },
  ],
  modelsTitle: "Модели, которые принимают фото",
  modelsLead:
    "Здесь есть и Клинг (Kling), и Сиданс (Seedance). Не все видеомодели работают с картинкой, поэтому берите одну из этих.",
  models: [
    { slug: "kling-4-5", note: "480p и 1080p, 5 или 10 секунд" },
    { slug: "seedance-2-6", note: "720p со звуком, 5 или 10 секунд" },
    { slug: "seedance-2-6-flash", note: "Дешевле Seedance 2.6" },
    { slug: "meta-muse-video-2-0", note: "720p со звуком, 5 или 10 секунд" },
    { slug: "veo-3-1", note: "От Google, до 8 секунд в 1080p" },
  ],
  catalogHref: "/models/video-generation",
  price: {
    lead: "Цена ролика списывается с баланса. Если генерация не получилась, деньги не списываются.",
    rows: ["kling-clip"],
  },
  faq: [
    {
      question: "Что нужно, чтобы оживить фото?",
      answer:
        "Зарегистрируйтесь, выберите видеомодель, которая принимает картинку, прикрепите снимок и опишите движение обычными словами. Готовый ролик появится в чате.",
    },
    {
      question: "Можно ли оживить старое или семейное фото?",
      answer:
        "Прикрепить можно любой снимок в подходящем формате, но результат зависит от его качества и от модели: лица в движении могут измениться. У разработчиков моделей есть свои правила, поэтому фото или запрос могут быть отклонены.",
    },
    {
      question: "Какой длины получается видео?",
      answer:
        "Один запуск — один короткий ролик от 4 до 12 секунд, в зависимости от модели и настроек.",
    },
    {
      question: "Нужно ли выбирать формат кадра?",
      answer:
        "Как правило, нет: большинство моделей повторяют пропорции снимка. В Meta Muse Video формат берётся из настроек: выберите подходящий под свою картинку, иначе часть изображения может пропасть. Veo делает только горизонтальные (16:9) или вертикальные (9:16) ролики, поэтому квадратный снимок или кадр 4:3 свою форму не сохранит.",
    },
    mediaHistoryFaq,
    priceFaq,
    vpnFaq,
  ],
  finalTitle: "Оживите свой снимок",
};
