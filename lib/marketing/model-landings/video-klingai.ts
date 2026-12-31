/**
 * Landings for the Kling AI video models.
 *
 * Registry facts the copy follows: clips are 5 or 10 seconds, quality has an
 * std/pro mode, the text-to-video models offer 16:9/9:16/1:1 and take no image
 * input, and the image-to-video model requires an image and follows its
 * proportions instead of an aspect setting.
 *
 * Kling 4.5 is a preview and differs: one model for text and one optional image,
 * 480p or 1080p instead of std/pro, the same three aspect ratios. Kling 3.0 stays current.
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import {
  buildChips,
  buildVideoSteps,
  mediaHistoryFaq,
  sharedMediaFaq,
} from "./media-shared";
import {
  KLING_25_TURBO_SLUG,
  KLING_26_SLUG,
  KLING_30_I2V_SLUG,
  KLING_30_SLUG,
  KLING_45_SLUG,
  MUSE_VIDEO_20_SLUG,
  NANO_BANANA_SLUG,
  SEEDANCE_26_FLASH_SLUG,
  SEEDANCE_26_SLUG,
  VEO_SLUG,
  vpnBenefit,
} from "./shared";
import type { LandingBenefit, ModelLanding } from "./types";

const durationBenefit: LandingBenefit = {
  icon: "ratio",
  title: "5 или 10 секунд, std или pro",
  text: "Длительность и режим качества выбираются прямо в чате: короткий черновик в std — или десятисекундный ролик в pro.",
};

export const klingaiVideoLandings: ModelLanding[] = [
  {
    kind: "video",
    slug: KLING_45_SLUG,
    updatedAt: "2026-12-31",
    modelId: "kling-4.5",
    name: "Kling 4.5",
    vendor: "Kling AI",
    accent: "indigo",
    badge: "Kling AI · Предварительная версия · Видео",
    h1Top: "Kling 4.5 —",
    h1Gradient: "видео со звуком в 480p и 1080p",
    sub: `Новая модель Kling AI, Kling 4.5 (Клинг), уже в GIPITI в предварительной версии — ролики со звуком по описанию или из вашей картинки, на 5 или 10 секунд: черновик в 480p или чистовик в 1080p. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Kling 4.5",
    metaTitle: "Kling 4.5 — нейросеть для видео в 1080p со звуком | GIPITI",
    metaDescription:
      "Kling 4.5 (Клинг, preview) в GIPITI — видео со звуком по тексту или из картинки: 5 или 10 секунд, 480p для черновика и 1080p для финала. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Белая лошадь скачет по кромке зимнего поля, из-под копыт летит снег, низкое солнце, камера летит рядом, топот и дыхание лошади",
      aiIntro: "Готово — **ролик в 1080p** со звуком копыт:",
      aspect: "16:9",
      resultCaption: "Белая лошадь на зимнем поле · низкое солнце",
      resultMeta: "5 секунд · 1920 × 1080 · 16:9 · со звуком",
      sample: {
        src: "/images/model-landings/kling-4-5/white-horse-snow.webp",
        alt: "Кадр из ролика: белая лошадь бежит по заснеженной дороге через поле, справа деревянная изгородь, над горизонтом золотистый свет низкого солнца",
        width: 1280,
        height: 720,
        video: {
          src: "/videos/model-landings/kling-4-5/white-horse-snow.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "zap",
        title: "Черновик и чистовик",
        text: "480p стоит почти в четыре раза дешевле: проверьте на нём идею, а удачную сцену запустите в 1080p.",
      },
      {
        icon: "video",
        title: "Одна модель для двух сценариев",
        text: "Kling 4.5 снимает ролик по тексту и оживляет готовую картинку. Прикрепить можно одно изображение в JPEG, PNG или WebP.",
      },
      {
        icon: "ratio",
        title: "Три формата, 5 или 10 секунд",
        text: "16:9, 9:16 и 1:1 — формат, длительность и качество выбираются в чате. Ролик из картинки повторяет её пропорции.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Kling 4.5",
      "Опишите кадр, движение камеры и звуки — при желании прикрепите одну картинку. Выберите 480p или 1080p."
    ),
    audience: [
      {
        title: "Мастерские и ремесло",
        text: "Крупные планы рук и материала для портфолио и соцсетей.",
        userMessage:
          "Крупный план: руки гончара поднимают вазу из мокрой глины на вращающемся круге, тёплый свет мастерской, мягкий гул круга",
        aiReply: "**Ролик 1080p** · ваза на гончарном круге",
        sample: {
          src: "/images/model-landings/kling-4-5/potter-vase.webp",
          alt: "Кадр из ролика: руки гончара тянутся к заготовке из мокрой глины на вращающемся круге в тёплом свете мастерской",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/kling-4-5/potter-vase.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Рестораны и доставка",
        text: "Вертикальный ролик о блюде на 10 секунд — без съёмочной смены.",
        userMessage:
          "Официант в уютном ресторане ставит на стол тарелку с пастой, посыпает сыром, поднимается пар, негромкая музыка и звон приборов, 9:16",
        aiReply: "**Ролик 9:16** · паста с тёртым сыром",
        sample: {
          src: "/images/model-landings/kling-4-5/pasta-restaurant.webp",
          alt: "Кадр из вертикального ролика: официант в жилете несёт тарелку пасты между столиками с белыми скатертями под тёплыми лампами",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/kling-4-5/pasta-restaurant.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Интернет-магазины",
        text: "Из фото товара получается короткий ролик с облётом камеры.",
        userMessage:
          "Камера медленно объезжает флакон, блики скользят по стеклу 📎 perfume.jpg",
        aiReply: "**Черновик 480p** · облёт флакона, 1:1",
        sample: {
          src: "/images/model-landings/kling-4-5/perfume-orbit.webp",
          alt: "Кадр из ролика: стеклянный флакон духов в каплях воды стоит на белом мраморе рядом с веточкой лаванды на тёмном фоне",
          width: 640,
          height: 640,
          video: {
            src: "/videos/model-landings/kling-4-5/perfume-orbit.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Kling 4.5?",
        answer:
          "Видеомодель Kling AI, которая создаёт ролики со звуком по тексту или из одной картинки. В GIPITI она доступна в предварительной версии, без VPN и с оплатой российскими картами.",
      },
      {
        question: "Что значит «предварительная версия»?",
        answer:
          "Разработчик ещё не выпустил окончательный вариант, поэтому поведение модели может измениться, а сама она — стать недоступной. Kling 3.0 по-прежнему доступна в GIPITI.",
      },
      {
        question: "Чем 480p отличается от 1080p?",
        answer:
          "480p — черновой режим: ролик 16:9 получается 848 × 480 и стоит почти в четыре раза дешевле. 1080p — для финальной версии, 16:9 выходит 1920 × 1080.",
      },
      {
        question: "Сколько длится ролик и долго ли ждать?",
        answer:
          "5 или 10 секунд — выбираете перед запуском. Обычно это занимает полторы-три минуты, готовое видео появится в чате.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
      { name: "Meta Muse Video 2.0", tag: "Видео", slug: MUSE_VIDEO_20_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: KLING_30_SLUG,
    updatedAt: "2026-12-31",
    modelId: "kling-v3.0-t2v",
    name: "Kling 3.0",
    vendor: "Kling AI",
    accent: "indigo",
    badge: "Kling AI · Флагман линейки · Видео",
    h1Top: "Kling 3.0 —",
    h1Gradient: "кинематографичное видео по тексту",
    sub: `Флагманская видеомодель Kling AI, Kling 3.0 (Клинг), уже в GIPITI — кинематографичные ролики с озвучкой по текстовому описанию. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Kling 3.0",
    metaTitle: "Kling 3.0 — нейросеть для генерации видео по тексту | GIPITI",
    metaDescription:
      "Kling 3.0 (Клинг) в GIPITI — кинематографичное видео со звуком по текстовому описанию, 5 или 10 секунд. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Ролик: поезд идёт через осенний лес, камера летит рядом, шум колёс, 16:9",
      aiIntro: "Готово — **ролик со звуком**, камера движется рядом с поездом:",
      aspect: "16:9",
      resultCaption: "Поезд в осеннем лесу · пролёт камеры, шум колёс",
      resultMeta: "5 секунд · 16:9 · режим pro · со звуком",
    },
    benefits: [
      {
        icon: "video",
        title: "Кинематографичная картинка",
        text: "Kling славится движением камеры и композицией кадра: пролёты, наезды и смена планов выглядят как операторская работа.",
      },
      {
        icon: "volume",
        title: "Звук в комплекте",
        text: "Речь, эффекты и эмбиент модель генерирует вместе с видео — ролик получается готовым, а не немым.",
      },
      durationBenefit,
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Kling 3.0",
      "Опишите кадр и движение камеры: что происходит, откуда смотрим, какое настроение."
    ),
    audience: [
      {
        title: "Реклама и бренды",
        text: "Атмосферные ролики для кампаний — вместо съёмочной смены и локации.",
        userMessage: "Кофе наливают в чашку крупным планом, пар, тёплый свет",
        aiReply: "**Ролик** · наливают кофе, крупный план, пар",
      },
      {
        title: "Кино и клипы",
        text: "Раскадровки и превизуализация сцен до начала съёмок.",
        userMessage: "Сцена: герой идёт по пустой улице ночью, камера сзади",
        aiReply: "**Сцена** · ночная улица, камера следует сзади",
      },
      {
        title: "Соцсети",
        text: "Короткие вертикальные ролики под ленту и сторис.",
        userMessage:
          "Вертикальный ролик: капли дождя на стекле, вечерний город, 9:16",
        aiReply: "**Ролик 9:16** · капли на стекле, огни города",
      },
    ],
    faq: [
      {
        question: "Что такое Kling 3.0?",
        answer:
          "Kling 3.0 — флагманская модель Kling AI для генерации видео: создаёт кинематографичные ролики с озвучкой по текстовому описанию. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Какой длины получается ролик?",
        answer:
          "5 или 10 секунд — выбирается в чате вместе с режимом качества std или pro. Для более длинного видео сделайте несколько роликов и склейте их в редакторе.",
      },
      {
        question: "Можно ли сделать видео из своей картинки?",
        answer:
          "Для этого есть отдельная модель — Kling 3.0 Image-to-Video: она принимает ваше изображение и оживляет его. Kling 3.0 работает только с текстовым описанием.",
      },
      {
        question: "Есть ли модель Kling новее?",
        answer:
          "Да, в GIPITI доступна Kling 4.5 в предварительной версии: её можно запустить по тексту или из картинки, в 480p или 1080p. Kling 3.0 никуда не уходит: пользуйтесь той, что лучше подходит для задачи.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      {
        name: "Kling 3.0 Image-to-Video",
        tag: "Видео",
        slug: KLING_30_I2V_SLUG,
      },
      { name: "Kling 4.5", tag: "Видео", slug: KLING_45_SLUG },
      { name: "Kling 2.6", tag: "Видео", slug: KLING_26_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: KLING_30_I2V_SLUG,
    updatedAt: "2026-12-31",
    modelId: "kling-v3.0-i2v",
    name: "Kling 3.0 Image-to-Video",
    vendor: "Kling AI",
    accent: "blue",
    badge: "Kling AI · Из картинки в видео · Видео",
    h1Top: "Kling 3.0 Image-to-Video —",
    h1Gradient: "оживите своё изображение",
    sub: `Модель Kling AI, Kling 3.0 Image-to-Video (Клинг), уже в GIPITI — превращает вашу картинку в короткое видео со звуком по текстовому описанию. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Kling 3.0 Image-to-Video",
    metaTitle: "Kling 3.0 Image-to-Video — видео из изображения | GIPITI",
    metaDescription:
      "Kling 3.0 Image-to-Video (Клинг) в GIPITI — превращает изображение в видео со звуком по описанию на русском. Без VPN, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Оживи это фото: пусть волосы развеваются, а камера медленно приближается 📎 portrait.jpg",
      aiIntro: "Готово — **картинка ожила**, камера медленно наезжает:",
      aspect: "9:16",
      resultCaption: "Портрет ожил · лёгкое движение, наезд камеры",
      resultMeta: "5 секунд · пропорции исходной картинки · со звуком",
    },
    benefits: [
      {
        icon: "image",
        title: "Работает с вашим изображением",
        text: "Загрузите фото, иллюстрацию или кадр — модель сохранит композицию и добавит движение, о котором вы попросили.",
      },
      {
        icon: "volume",
        title: "Со звуком",
        text: "Kling генерирует звуковую дорожку вместе с видео: эмбиент, эффекты и речь — озвучивать отдельно не нужно.",
      },
      durationBenefit,
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Kling 3.0 Image-to-Video",
      "Прикрепите изображение — без него модель не запустится — и опишите нужное движение."
    ),
    audience: [
      {
        title: "Фотографы и авторы",
        text: "Оживить кадр для соцсетей: лёгкое движение вместо статичного фото.",
        userMessage:
          "Добавь движение облакам и лёгкий наезд камеры 📎 landscape.jpg",
        aiReply: "**Пейзаж ожил** · облака плывут, лёгкий наезд",
      },
      {
        title: "Магазины и бренды",
        text: "Карточка товара в движении — заметнее в ленте, чем обычное фото.",
        userMessage:
          "Пусть товар медленно вращается на подставке 📎 product.png",
        aiReply: "**Товар вращается** · мягкий свет, плавное движение",
      },
      {
        title: "Иллюстраторы",
        text: "Анимация собственных рисунков без покадровой работы.",
        userMessage:
          "Оживи иллюстрацию: пусть огонь в камине мерцает 📎 art.png",
        aiReply: "**Иллюстрация ожила** · мерцание огня в камине",
      },
    ],
    faq: [
      {
        question: "Что такое Kling 3.0 Image-to-Video?",
        answer:
          "Это версия Kling 3.0, которая создаёт видео из вашего изображения: вы прикрепляете картинку и описываете, что должно происходить в кадре. В GIPITI модель доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Обязательно ли прикреплять изображение?",
        answer:
          "Да, это модель image-to-video — без картинки она не запустится. Если нужно видео по одному текстовому описанию, выберите обычный Kling 3.0 или Veo 3.1.",
      },
      {
        question: "Можно ли выбрать формат кадра?",
        answer:
          "Нет — ролик наследует пропорции вашего изображения, поэтому кадр не растягивается. Длительность и режим качества при этом настраиваются.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
      { name: "Nano Banana", tag: "Изображения", slug: NANO_BANANA_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: KLING_26_SLUG,
    updatedAt: "2026-12-31",
    modelId: "kling-v2.6-t2v",
    name: "Kling 2.6",
    vendor: "Kling AI",
    accent: "sky",
    badge: "Kling AI · Нативный звук · Видео",
    h1Top: "Kling 2.6 —",
    h1Gradient: "видео с речью и эффектами",
    sub: `Модель Kling AI с нативным звуком, Kling 2.6 (Клинг), уже в GIPITI — речь, звуковые эффекты и эмбиент генерируются вместе с видео. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Kling 2.6",
    metaTitle: "Kling 2.6 — генерация видео со звуком по тексту | GIPITI",
    metaDescription:
      "Kling 2.6 (Клинг) в GIPITI — видео с нативным звуком: речь, эффекты и эмбиент за один проход. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Ролик: бариста здоровается и ставит чашку на стойку, слышно кофемашину, 16:9",
      aiIntro: "Готово — **реплика и звук кофемашины** в одном проходе:",
      aspect: "16:9",
      resultCaption: "Бариста у стойки · реплика, шум кофемашины",
      resultMeta: "5 секунд · 16:9 · нативный звук",
    },
    benefits: [
      {
        icon: "volume",
        title: "Речь, эффекты и эмбиент",
        text: "Звук рождается вместе с картинкой, поэтому губы попадают в реплику, а шаги совпадают с движением — сводить дорожки не нужно.",
      },
      {
        icon: "video",
        title: "Живые сцены с людьми",
        text: "Диалоги, жесты и мимика — 2.6 хорошо держит человека в кадре на всей длине ролика.",
      },
      durationBenefit,
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Kling 2.6",
      "Опишите сцену и что должно звучать: реплику, шум среды или эффект."
    ),
    audience: [
      {
        title: "Реклама и обучение",
        text: "Ролики с говорящим героем — без актёра, микрофона и студии.",
        userMessage: "Девушка говорит в камеру: «Мы открылись!» — кафе на фоне",
        aiReply: "**Ролик** · реплика «Мы открылись!», кафе на фоне",
      },
      {
        title: "Соцсети",
        text: "Короткие сценки со звуком, которые работают без субтитров.",
        userMessage: "Сценка: кот роняет чашку со стола, слышен звон",
        aiReply: "**Сценка** · падение чашки, звон посуды",
      },
      {
        title: "Игры и анимация",
        text: "Прототипы сцен с озвучкой для питчей и тестов.",
        userMessage:
          "Рыцарь вынимает меч из ножен, металлический звук, крупный план",
        aiReply: "**Сцена** · меч из ножен, металлический звук",
      },
    ],
    faq: [
      {
        question: "Что такое Kling 2.6?",
        answer:
          "Kling 2.6 — модель Kling AI с нативным звуком: речь, звуковые эффекты и эмбиент генерируются вместе с видео за один проход. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Чем Kling 2.6 отличается от Kling 3.0?",
        answer:
          "3.0 — новее и кинематографичнее по картинке и движению камеры. 2.6 остаётся сильной в сценах с людьми и звуком и стоит дешевле. Обе модели входят в одну подписку.",
      },
      {
        question: "Говорит ли модель по-русски?",
        answer:
          "Реплики на русском модель произносит, но качество озвучки бывает разным. Для важного ролика проверьте результат и при необходимости упростите фразу — короткие реплики звучат чище.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      { name: "Kling 2.5 Turbo", tag: "Видео", slug: KLING_25_TURBO_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: KLING_25_TURBO_SLUG,
    updatedAt: "2026-12-31",
    modelId: "kling-v2.5-turbo-t2v",
    name: "Kling 2.5 Turbo",
    vendor: "Kling AI",
    accent: "emerald",
    badge: "Kling AI · Быстро и недорого · Видео",
    h1Top: "Kling 2.5 Turbo —",
    h1Gradient: "быстрая генерация видео",
    sub: `Быстрая и доступная видеомодель Kling AI, Kling 2.5 Turbo (Клинг), уже в GIPITI — ролики по текстовому описанию, когда нужно много и недорого. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Kling 2.5 Turbo",
    metaTitle: "Kling 2.5 Turbo — быстрая генерация видео по тексту | GIPITI",
    metaDescription:
      "Kling 2.5 Turbo (Клинг) в GIPITI — быстрая и доступная генерация видео по текстовому описанию, 5 или 10 секунд. Без VPN, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Быстрый ролик для теста: капучино на столе, лёгкий пар, вид сверху, 1:1",
      aiIntro: "Готово. Если направление верное — повторим в старшей модели:",
      aspect: "1:1",
      resultCaption: "Капучино сверху · лёгкий пар, мягкий свет",
      resultMeta: "5 секунд · 1:1 · режим std",
    },
    benefits: [
      {
        icon: "zap",
        title: "Быстрый результат",
        text: "Turbo создавалась под скорость: ролик приходит заметно быстрее, поэтому идеи удобно проверять пачками.",
      },
      {
        icon: "wallet",
        title: "Самая доступная в линейке",
        text: "Дешевле старших моделей Kling — можно перебрать несколько вариантов сцены и только потом снимать финальный в 3.0.",
      },
      durationBenefit,
      vpnBenefit,
    ],
    steps: buildVideoSteps("Kling 2.5 Turbo"),
    audience: [
      {
        title: "Тесты и черновики",
        text: "Проверить идею сцены до того, как тратить бюджет на старшую модель.",
        userMessage: "Проверь сцену: дрон летит над полем на закате",
        aiReply: "**Черновик** · пролёт дрона над полем, закат",
      },
      {
        title: "Контент каждый день",
        text: "Много коротких роликов под ленту — без ожидания и лишних затрат.",
        userMessage: "Пять фоновых роликов с абстрактными градиентами, 9:16",
        aiReply: "**Ролик 1 из 5** · абстрактный градиент, 9:16",
      },
      {
        title: "Первое знакомство",
        text: "Попробовать генерацию видео и понять, как формулировать запрос.",
        userMessage: "Сделай ролик: цветок распускается ускоренной съёмкой",
        aiReply: "**Ролик** · цветок распускается, таймлапс",
      },
    ],
    faq: [
      {
        question: "Что такое Kling 2.5 Turbo?",
        answer:
          "Kling 2.5 Turbo — быстрая и доступная модель Kling AI для генерации видео по текстовому описанию. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Чем Turbo отличается от Kling 3.0?",
        answer:
          "3.0 даёт кинематографичную картинку и звук, но стоит дороже. Turbo — про скорость и цену: удобна для черновиков и большого потока роликов. Обе модели входят в одну подписку.",
      },
      mediaHistoryFaq,
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Kling 2.6", tag: "Видео", slug: KLING_26_SLUG },
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      {
        name: "Seedance 2.6 Flash",
        tag: "Видео",
        slug: SEEDANCE_26_FLASH_SLUG,
      },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
    ]),
  },
];
