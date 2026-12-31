/**
 * Landings for the ByteDance video models: Seedance 2.6 Flash, 2.6, 2.5 Flash,
 * 2.5, 2.0 and 2.0 Fast. Both 2.6 models and 2.5 Flash render 720p clips with
 * sound, 5 or 10 s, from text or one image — no 1080p, no 30 s, no reference or
 * editing modes. Seedance 2.5 and 2.5 Flash are the previous generation.
 *
 * Registry facts the copy follows: 5- or 10-second clips, six aspect ratios
 * and an optional image input (text-to-video or image-to-video).
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import {
  buildChips,
  buildVideoSteps,
  mediaHistoryFaq,
  sharedMediaFaq,
} from "./media-shared";
import {
  GROK_IMAGINE_VIDEO_LITE_SLUG,
  KLING_25_TURBO_SLUG,
  KLING_30_SLUG,
  KLING_45_SLUG,
  MUSE_VIDEO_20_SLUG,
  SEEDANCE_25_FLASH_SLUG,
  SEEDANCE_25_SLUG,
  SEEDANCE_26_FLASH_SLUG,
  SEEDANCE_26_SLUG,
  SEEDANCE_FAST_SLUG,
  SEEDANCE_SLUG,
  SEEDREAM_45_SLUG,
  SEEDREAM_55_SLUG,
  VEO_SLUG,
  vpnBenefit,
} from "./shared";
import type { LandingBenefit, ModelLanding } from "./types";

const imageInputBenefit: LandingBenefit = {
  icon: "image",
  title: "По тексту или из картинки",
  text: "Опишите сцену словами — или прикрепите изображение, и модель оживит его. Работают оба сценария, выбирать заранее не нужно.",
};

const aspectBenefit: LandingBenefit = {
  icon: "ratio",
  title: "Шесть форматов, 5 или 10 секунд",
  text: "От вертикального 9:16 под сторис до широкого 21:9 — формат и длительность выбираются прямо в чате.",
};

export const bytedanceVideoLandings: ModelLanding[] = [
  {
    kind: "video",
    slug: SEEDANCE_26_FLASH_SLUG,
    updatedAt: "2026-12-31",
    modelId: "seedance-2.6-flash",
    name: "Seedance 2.6 Flash",
    vendor: "ByteDance",
    accent: "sky",
    badge: "ByteDance · Новинка · Дешевле Seedance 2.6 · Видео",
    h1Top: "Seedance 2.6 Flash —",
    h1Gradient: "ролики со звуком по доступной цене",
    sub: `Seedance 2.6 Flash (Сиданс) — облегчённая версия Seedance 2.6 — уже в GIPITI: ролики 720p со звуком по описанию или из вашей картинки, на 5 или 10 секунд. Заметно дешевле старшей модели, поэтому удобно для проб и частых публикаций. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Seedance 2.6 Flash",
    metaTitle: "Seedance 2.6 Flash — недорогое видео со звуком | GIPITI",
    metaDescription:
      "Seedance 2.6 Flash (Сиданс) в GIPITI — доступная версия Seedance 2.6: ролики 720p со звуком на 5 или 10 секунд по тексту или картинке. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Щенок корги бежит по мелкой воде вдоль берега моря на закате, брызги летят в камеру, плеск воды и радостный лай",
      aiIntro: "Готово — **корги на закате**, с плеском воды:",
      aspect: "16:9",
      resultCaption: "Корги бежит по кромке моря · закат, брызги",
      resultMeta: "5 секунд · 1280 × 720 · 16:9 · со звуком",
      sample: {
        src: "/images/model-landings/seedance-2-6-flash/corgi-beach-sunset.webp",
        alt: "Кадр из ролика: щенок корги бежит по мелкой воде вдоль берега моря под золотистым закатным небом, из-под лап летят брызги",
        width: 1280,
        height: 720,
        video: {
          src: "/videos/model-landings/seedance-2-6-flash/corgi-beach-sunset.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "wallet",
        title: "Почти вдвое дешевле Seedance 2.5 Flash",
        text: "Новая лёгкая модель ByteDance стоит заметно меньше предыдущей, а ролик на ней примерно втрое дешевле, чем на Seedance 2.6.",
      },
      {
        icon: "volume",
        title: "Звук сразу в ролике",
        text: "Звуки сцены и атмосфера создаются вместе с картинкой — подбирать их отдельно не нужно.",
      },
      {
        icon: "ratio",
        title: "Шесть форматов, 5 или 10 секунд",
        text: "От вертикального 9:16 до широкого 21:9; формат и длительность выбираются перед запуском. Качество — 720p.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Seedance 2.6 Flash",
      "Опишите, что происходит в кадре и что слышно, — или прикрепите одну картинку в JPEG, PNG или WebP, которую нужно оживить."
    ),
    audience: [
      {
        title: "Соцсети и сторис",
        text: "Вертикальные ролики под ленту, до 10 секунд.",
        userMessage:
          "Уличный музыкант в пальто играет на саксофоне под фонарём, медленно падает снег, прохожие с зонтами, тёплый свет витрин, звучит джаз, 9:16",
        aiReply: "**Вертикальный ролик** · саксофонист под снегом",
        sample: {
          src: "/images/model-landings/seedance-2-6-flash/saxophonist-snow.webp",
          alt: "Кадр из вертикального ролика: мужчина в тёмном пальто играет на саксофоне под уличным фонарём, падает снег, за ним светятся витрины",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/seedance-2-6-flash/saxophonist-snow.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Блоги и уютный контент",
        text: "Атмосферные вставки с домашними сценами — без съёмок.",
        userMessage:
          "Рыжий котёнок на подоконнике ловит лапой капли дождя, поворачивает голову к камере и моргает, за окном огни города",
        aiReply: "**Ролик** · котёнок ловит капли на стекле",
        sample: {
          src: "/images/model-landings/seedance-2-6-flash/kitten-rain.webp",
          alt: "Кадр из ролика: рыжий котёнок на подоконнике трогает лапой стекло, за окном огни вечернего города",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-6-flash/kitten-rain.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Детские книги и сказки",
        text: "Иллюстрация из книги становится короткой сценой с движением и звуком.",
        userMessage:
          "Оживи рисунок: ёжик идёт по тропинке, луч фонарика покачивается, падают листья 📎 hedgehog.png",
        aiReply: "**Рисунок ожил** · ёжик идёт по тропинке",
        sample: {
          src: "/images/model-landings/seedance-2-6-flash/hedgehog-walk.webp",
          alt: "Кадр из ролика: нарисованный акварелью ёжик с рюкзачком и фонариком идёт по осенней тропинке мимо домика в корнях дерева, падают листья",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/seedance-2-6-flash/hedgehog-walk.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Seedance 2.6 Flash?",
        answer:
          "Это более доступная по цене версия видеомодели Seedance 2.6 от ByteDance: создаёт ролики со звуком по тексту или из одной картинки. Она пришла на смену Seedance 2.5 Flash.",
      },
      {
        question: "Чем Flash отличается от Seedance 2.6?",
        answer:
          "Главное отличие — цена: ролик на Flash стоит примерно втрое дешевле такого же на Seedance 2.6. Длительность, форматы и качество 720p у них в GIPITI одинаковые, так что одну сцену легко прогнать на обеих.",
      },
      {
        question: "Какой длины ролики и сколько ждать?",
        answer:
          "На выбор 5 или 10 секунд, всегда в 720p и со звуком. Форматов шесть, от вертикального 9:16 до широкого 21:9. Обычно ролик готов за минуту-полторы.",
      },
      {
        question: "Какую картинку можно оживить?",
        answer:
          "Одно изображение в JPEG, PNG или WebP: прикрепите его и опишите, что должно двигаться. Ролик сохранит пропорции картинки. Без вложения модель сделает ролик по одному тексту.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
      { name: "Kling 4.5", tag: "Видео", slug: KLING_45_SLUG },
      { name: "Meta Muse Video 2.0", tag: "Видео", slug: MUSE_VIDEO_20_SLUG },
      { name: "Seedream 5.5", tag: "Изображения", slug: SEEDREAM_55_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: SEEDANCE_26_SLUG,
    updatedAt: "2026-12-31",
    modelId: "seedance-2.6",
    name: "Seedance 2.6",
    vendor: "ByteDance",
    accent: "violet",
    badge: "ByteDance · Новинка · Видео",
    h1Top: "Seedance 2.6 —",
    h1Gradient: "новая видеомодель ByteDance",
    sub: `Новая модель Seedance 2.6 (Сиданс) уже в GIPITI — ролики 720p со звуком по описанию или из вашей картинки, на 5 или 10 секунд, в шести форматах. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Seedance 2.6",
    metaTitle: "Seedance 2.6 — нейросеть для генерации видео | GIPITI",
    metaDescription:
      "Seedance 2.6 (Сиданс) в GIPITI — новая видеомодель ByteDance: ролики 720p со звуком на 5 или 10 секунд по тексту или из картинки. Без VPN, на русском, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Парусный корабль прорезает штормовые волны на закате, брызги летят на палубу, камера движется рядом с бортом, шум ветра, скрип мачт",
      aiIntro: "Готово — **шторм на закате**, камера идёт вдоль борта:",
      aspect: "16:9",
      resultCaption: "Парусник в штормовом море · закат, брызги",
      resultMeta: "5 секунд · 1280 × 720 · 16:9 · со звуком",
      sample: {
        src: "/images/model-landings/seedance-2-6/sailing-ship-storm.webp",
        alt: "Кадр из ролика: деревянный парусник разрезает тёмную волну под хмурым небом, на горизонте оранжевая полоса заката",
        width: 1280,
        height: 720,
        video: {
          src: "/videos/model-landings/seedance-2-6/sailing-ship-storm.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "video",
        title: "Сцены с движением камеры",
        text: "Опишите, откуда смотрим и куда движется камера, — пролёт, проход рядом или медленный наезд задаются обычными словами.",
      },
      {
        icon: "volume",
        title: "Звук вместе с видео",
        text: "Ветер, волны, скрип дерева и атмосфера сцены создаются в том же запуске, что и картинка.",
      },
      {
        icon: "image",
        title: "По тексту или из картинки",
        text: "Опишите сцену словами или прикрепите одно изображение в JPEG, PNG или WebP, чтобы модель его оживила. Пропорции ролика будут как у картинки.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Seedance 2.6",
      "Что происходит в кадре, как движется камера и какие звуки слышны — обычными словами."
    ),
    audience: [
      {
        title: "Тревел и презентации",
        text: "Масштабные виды для заставок и роликов о путешествиях.",
        userMessage:
          "Вид с высоты: разноцветные воздушные шары поднимаются над туманной долиной на рассвете, гудят горелки, вдали звонит колокол",
        aiReply: "**Ролик на 10 секунд** · шары над долиной",
        sample: {
          src: "/images/model-landings/seedance-2-6/balloons-foggy-valley.webp",
          alt: "Кадр из ролика: десятки разноцветных воздушных шаров над туманной долиной на рассвете, на переднем плане красно-жёлтый полосатый шар",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-6/balloons-foggy-valley.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Кафе и малый бизнес",
        text: "Обычное фото заведения становится живым кадром для соцсетей.",
        userMessage:
          "Оживи фото: солнечные блики бегут по столу, над чашкой пар, за окном качаются деревья и едет велосипедист 📎 cafe.jpg",
        aiReply: "**Фото ожило** · пар над чашкой и жизнь за окном",
        sample: {
          src: "/images/model-landings/seedance-2-6/cafe-alive.webp",
          alt: "Кадр из ролика: чашка кофе и круассан на столике у окна кафе, за окном зелёная улица",
          width: 960,
          height: 960,
          video: {
            src: "/videos/model-landings/seedance-2-6/cafe-alive.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Мастера и флористы",
        text: "Вертикальные ролики о ремесле без оператора и студии.",
        userMessage:
          "Флорист собирает букет пионов, крупный план рук, шелест бумаги, мягкий дневной свет",
        aiReply: "**Ролик 9:16** · руки собирают букет",
        sample: {
          src: "/images/model-landings/seedance-2-6/florist-peonies.webp",
          alt: "Кадр из вертикального ролика: рука держит букет розовых и белых пионов над листами бумаги на деревянном столе",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/seedance-2-6/florist-peonies.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Seedance 2.6?",
        answer:
          "Видеомодель ByteDance, которая пришла на смену Seedance 2.5: создаёт ролики со звуком по текстовому описанию или из загруженной картинки. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Какой длины и в каком качестве получаются ролики?",
        answer:
          "5 или 10 секунд, 720p, один из шести форматов от 9:16 до 21:9. Ролик в формате 16:9 — 1280 × 720. Обычно ролик готовится около трёх минут.",
      },
      {
        question: "Есть ли в ролике звук?",
        answer:
          "Да, модель создаёт звуки сцены вместе с видео. Примеры на этой странице воспроизводятся без звука, а в чате готовый ролик приходит со звуком.",
      },
      {
        question: "Seedance 2.6 или 2.6 Flash?",
        answer:
          "Flash заметно дешевле при тех же длительности и форматах. Для черновиков и частых публикаций начните с неё, а удачную сцену повторите на Seedance 2.6 и сравните.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      {
        name: "Seedance 2.6 Flash",
        tag: "Видео",
        slug: SEEDANCE_26_FLASH_SLUG,
      },
      { name: "Kling 4.5", tag: "Видео", slug: KLING_45_SLUG },
      { name: "Seedance 2.5", tag: "Видео", slug: SEEDANCE_25_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Seedream 5.5", tag: "Изображения", slug: SEEDREAM_55_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: SEEDANCE_25_FLASH_SLUG,
    updatedAt: "2026-12-31",
    modelId: "seedance-2.5-flash",
    name: "Seedance 2.5 Flash",
    vendor: "ByteDance",
    accent: "sky",
    badge: "ByteDance · Предыдущая версия · Видео",
    h1Top: "Seedance 2.5 Flash —",
    h1Gradient: "видео со звуком дешевле Seedance 2.5",
    sub: `Предыдущая лёгкая видеомодель ByteDance Seedance 2.5 Flash (Сиданс) осталась в GIPITI — ролики 720p со звуком по описанию или из вашей картинки, на 5 или 10 секунд. Дешевле старшей модели, поэтому удобно пробовать сцены. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Seedance 2.5 Flash",
    metaTitle: "Seedance 2.5 Flash — видео со звуком от ByteDance | GIPITI",
    metaDescription:
      "Seedance 2.5 Flash (Сиданс) в GIPITI — более доступная версия Seedance 2.5: ролики 720p со звуком на 5 или 10 секунд по тексту или картинке. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Деревянная рыбацкая лодка выходит из тумана на зеркальное озеро, рябь расходится по воде, золотой рассвет, 16:9",
      aiIntro: "Готово — **золотой рассвет** на озере, ролик со звуком:",
      aspect: "16:9",
      resultCaption: "Лодка в тумане · рассвет на озере",
      resultMeta: "5 секунд · 720p · 16:9 · со звуком",
      sample: {
        src: "/images/model-landings/seedance-2-5-flash/misty-boat.webp",
        alt: "Кадр из ролика: деревянная лодка выходит из тумана на озеро в рассветном свете",
        width: 1280,
        height: 720,
        video: {
          src: "/videos/model-landings/seedance-2-5-flash/misty-boat.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "wallet",
        title: "Дешевле Seedance 2.5",
        text: "Flash — облегчённый вариант Seedance 2.5: по прайсу он стоит меньше, поэтому сцену можно сначала прогнать на нём.",
      },
      {
        icon: "volume",
        title: "Звук сразу в ролике",
        text: "Модель создаёт звуковую дорожку вместе с картинкой: звуки сцены и атмосферу — озвучивать ролик отдельно не нужно.",
      },
      {
        icon: "ratio",
        title: "Шесть форматов, 5 или 10 секунд",
        text: "От вертикального 9:16 до широкого 21:9; длительность и формат выбираете перед запуском. Качество — 720p.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Seedance 2.5 Flash",
      "Опишите, что происходит в кадре и что слышно, — или прикрепите одну картинку, которую нужно оживить."
    ),
    audience: [
      {
        title: "Реклама и товары",
        text: "Короткие предметные ролики для карточки или рекламы: движение камеры и звук без съёмки.",
        userMessage:
          "Чашка чая на подоконнике, поднимается пар, за окном моросит дождь, камера медленно приближается",
        aiReply: "**Ролик** · чашка у окна, дождь за стеклом",
        sample: {
          src: "/images/model-landings/seedance-2-5-flash/tea-window.webp",
          alt: "Кадр из ролика: белая чашка на подоконнике, за мокрым стеклом город",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-5-flash/tea-window.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Соцсети и Reels",
        text: "Вертикальные клипы под ленту — проверьте идею за пару запросов.",
        userMessage:
          "Кондитер посыпает сахарной пудрой свежий круассан, замедленная съёмка, пудра искрится в луче света, 9:16",
        aiReply: "**Вертикальный ролик** · пудра на круассане, 9:16",
        sample: {
          src: "/images/model-landings/seedance-2-5-flash/sugar-croissant.webp",
          alt: "Кадр из ролика: сахарная пудра сыплется на свежий круассан",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/seedance-2-5-flash/sugar-croissant.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Оживление иллюстраций",
        text: "Превратите одну картинку в короткую сцену: движение, атмосфера и звук.",
        userMessage:
          "Оживи эту иллюстрацию: лисёнок крадётся по осеннему лесу, листья кружатся и шуршат 📎 fox.png",
        aiReply: "**Кадр ожил** · лисёнок в осеннем лесу",
        sample: {
          src: "/images/model-landings/seedance-2-5-flash/fox-leaves.webp",
          alt: "Кадр из ролика: нарисованный лисёнок крадётся по осеннему лесу",
          width: 960,
          height: 960,
          video: {
            src: "/videos/model-landings/seedance-2-5-flash/fox-leaves.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Seedance 2.5 Flash?",
        answer:
          "Seedance 2.5 Flash — более доступный по цене вариант видеомодели Seedance 2.5 от ByteDance: создаёт ролики со звуком по тексту или из одной картинки. В GIPITI она работает без VPN и с оплатой российскими картами.",
      },
      {
        question: "Чем Flash отличается от Seedance 2.5?",
        answer:
          "Flash дешевле, и это главное отличие. Сцену удобно сначала проверить на ней, а понравившуюся идею повторить на Seedance 2.5 и сравнить результат. Обе модели есть в GIPITI.",
      },
      {
        question: "Чем новая Seedance 2.6 Flash отличается от 2.5 Flash?",
        answer:
          "Это следующая версия той же лёгкой модели, и ролик на ней стоит почти вдвое дешевле. Длительность 5 или 10 секунд и качество 720p не изменились. Для новых задач берите 2.6 Flash.",
      },
      {
        question: "Какой длины ролики и в каком качестве?",
        answer:
          "Ролик длится 5 или 10 секунд, качество — 720p, звук включён. Формат кадра — один из шести, от 9:16 до 21:9. Генерация занимает порядка минуты-двух, готовый ролик появится в чате.",
      },
      {
        question: "Можно ли оживить свою картинку?",
        answer:
          "Да, прикрепите одно изображение и опишите, что должно происходить. Без вложения модель сделает ролик по одному тексту.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      {
        name: "Seedance 2.6 Flash",
        tag: "Видео",
        slug: SEEDANCE_26_FLASH_SLUG,
      },
      { name: "Seedance 2.5", tag: "Видео", slug: SEEDANCE_25_SLUG },
      {
        name: "Grok Imagine Video Lite",
        tag: "Видео",
        slug: GROK_IMAGINE_VIDEO_LITE_SLUG,
      },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Seedream 5.5", tag: "Изображения", slug: SEEDREAM_55_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: SEEDANCE_25_SLUG,
    updatedAt: "2026-12-31",
    modelId: "seedance-2.5",
    name: "Seedance 2.5",
    vendor: "ByteDance",
    accent: "violet",
    badge: "ByteDance · Предыдущая версия · Видео",
    h1Top: "Seedance 2.5 —",
    h1Gradient: "связные сцены со звуком",
    sub: `Seedance 2.5 (Сиданс) — предыдущая версия — остаётся в GIPITI — ролики со звуком по описанию или из вашего изображения, с точным контролем сцены и связным повествованием. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Seedance 2.5",
    metaTitle: "Seedance 2.5 — нейросеть для генерации видео | GIPITI",
    metaDescription:
      "Seedance 2.5 (Сиданс) в GIPITI — предыдущая видеомодель ByteDance: ролики со звуком по тексту или из картинки, точный контроль сцены. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Бариста наливает молоко и рисует латте-арт, пар над чашкой, тёплый свет кофейни, 16:9",
      aiIntro: "Готово — **тёплый свет** и пар над чашкой:",
      aspect: "16:9",
      resultCaption: "Латте-арт крупным планом · тёплый свет",
      resultMeta: "5 секунд · 16:9 · со звуком",
      sample: {
        src: "/images/model-landings/seedance-2-5/latte-art.webp",
        alt: "Кадр из ролика: бариста наливает молоко в чашку и рисует латте-арт",
        width: 1280,
        height: 720,
        video: {
          src: "/videos/model-landings/seedance-2-5/latte-art.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "sparkles",
        title: "Связная сцена, а не набор кадров",
        text: "Seedance 2.5 создавалась под повествование: движение камеры, действия в кадре и звук складываются в одну историю, а не распадаются на куски.",
      },
      imageInputBenefit,
      aspectBenefit,
      vpnBenefit,
    ],
    steps: buildVideoSteps("Seedance 2.5"),
    audience: [
      {
        title: "Реклама и товары",
        text: "Продуктовые ролики с понятным сюжетом: распаковка, демонстрация, финальный кадр.",
        userMessage:
          "Наручные часы без надписей на тёмном камне, камера медленно приближается, свет скользит по металлу и стеклу",
        aiReply: "**Ролик** · наезд камеры на часы, скользящий свет",
        sample: {
          src: "/images/model-landings/seedance-2-5/watch-stone.webp",
          alt: "Кадр из ролика: металлические наручные часы на тёмном камне крупным планом",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-5/watch-stone.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Соцсети и блоги",
        text: "Вертикальные ролики под сторис и клипы — сразу в нужном формате.",
        userMessage:
          "Городская улица под дождём ночью, неоновые отражения, прохожий с прозрачным зонтом, 9:16",
        aiReply: "**Вертикальный ролик** · дождь и неон, 9:16",
        sample: {
          src: "/images/model-landings/seedance-2-5/neon-umbrella.webp",
          alt: "Кадр из ролика: прохожий с прозрачным зонтом на ночной улице с неоновыми отражениями",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/seedance-2-5/neon-umbrella.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Авторы контента",
        text: "Оживить готовый кадр: добавить движение, атмосферу и звук.",
        userMessage:
          "Оживи это фото: пусть волны набегают на берег и пена растекается по песку 📎 sea.jpg",
        aiReply: "**Кадр ожил** · волны набегают на берег",
        sample: {
          src: "/images/model-landings/seedance-2-5/sea-foam.webp",
          alt: "Кадр из ролика: волна набегает пеной на песчаный берег бирюзового моря",
          width: 960,
          height: 960,
          video: {
            src: "/videos/model-landings/seedance-2-5/sea-foam.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Seedance 2.5?",
        answer:
          "Seedance 2.5 — предыдущая версия видеомодели ByteDance: генерирует видео со звуком по текстовому описанию или из загруженного изображения. Новее — Seedance 2.6. В GIPITI доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Чем Seedance 2.6 отличается от 2.5?",
        answer:
          "2.6 — более новая версия, и для новых задач мы советуем начинать с неё. Seedance 2.5 остаётся в GIPITI: запустите один запрос на обеих и сравните результат на своей сцене.",
      },
      {
        question: "Чем Seedance 2.5 отличается от 2.0?",
        answer:
          "2.5 лучше держит замысел сцены и связность действия, аккуратнее работает с референсами. Seedance 2.0 и её версия Fast остаются доступнее по цене — все три модели есть в GIPITI.",
      },
      {
        question: "Можно ли сделать ролик из своей картинки?",
        answer:
          "Да. Прикрепите изображение и опишите движение — модель оживит кадр. Без вложения она сгенерирует видео по одному текстовому описанию.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
      {
        name: "Seedance 2.5 Flash",
        tag: "Видео",
        slug: SEEDANCE_25_FLASH_SLUG,
      },
      { name: "Seedance 2.0", tag: "Видео", slug: SEEDANCE_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      { name: "Seedream 4.5", tag: "Изображения", slug: SEEDREAM_45_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: SEEDANCE_SLUG,
    updatedAt: "2026-12-31",
    modelId: "seedance-2.0",
    name: "Seedance 2.0",
    vendor: "ByteDance",
    accent: "rose",
    badge: "ByteDance · Мультимодальная · Видео",
    h1Top: "Seedance 2.0 —",
    h1Gradient: "видео со звуком по тексту и картинке",
    sub: `Мультимодальная видеомодель ByteDance Seedance 2.0 (Сиданс) уже в GIPITI — ролики со звуком по описанию или из вашего изображения, с реалистичной физикой движения. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Seedance 2.0",
    metaTitle: "Seedance 2.0 — нейросеть для генерации видео | GIPITI",
    metaDescription:
      "Seedance 2.0 (Сиданс) в GIPITI — генерация видео со звуком по тексту или из изображения, реалистичная физика движения. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Яркий мяч падает на воду и поднимает корону брызг, замедленная съёмка, солнечный бассейн, 16:9",
      aiIntro: "Готово — **замедленная съёмка** с брызгами:",
      aspect: "16:9",
      resultCaption: "Мяч и брызги · замедленная съёмка",
      resultMeta: "5 секунд · 16:9 · со звуком",
      sample: {
        src: "/images/model-landings/seedance-2-0/ball-splash.webp",
        alt: "Кадр из ролика: жёлтый мяч падает в бассейн и поднимает корону брызг",
        width: 1280,
        height: 720,
        video: {
          src: "/videos/model-landings/seedance-2-0/ball-splash.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "sparkles",
        title: "Реалистичная физика движения",
        text: "Ткань, вода, волосы и падающие предметы ведут себя правдоподобно — Seedance 2.0 особенно сильна в динамичных сценах.",
      },
      imageInputBenefit,
      aspectBenefit,
      vpnBenefit,
    ],
    steps: buildVideoSteps("Seedance 2.0"),
    audience: [
      {
        title: "Реклама и товары",
        text: "Динамичные ролики с предметами: разлив, всплеск, падение, распаковка.",
        userMessage:
          "Молоко льётся в стакан крупным планом, всплеск, замедленная съёмка, голубой фон",
        aiReply: "**Ролик** · молоко крупным планом, слоу-мо",
        sample: {
          src: "/images/model-landings/seedance-2-0/milk-pour.webp",
          alt: "Кадр из ролика: молоко льётся в стакан с короной брызг на голубом фоне",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-0/milk-pour.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Спорт и активности",
        text: "Сцены с движением, где важна достоверная механика тела и предметов.",
        userMessage:
          "Спринтер стартует с колодок на красной беговой дорожке стадиона, камера сбоку, утреннее солнце",
        aiReply: "**Сцена** · старт с колодок, камера сбоку",
        sample: {
          src: "/images/model-landings/seedance-2-0/sprint-start.webp",
          alt: "Кадр из ролика: спринтер стартует с колодок на красной дорожке стадиона",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-0/sprint-start.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Авторы контента",
        text: "Оживить готовый кадр или собрать ролик под ленту — из текста или картинки.",
        userMessage:
          "Оживи это фото: пусть листья кружатся на ветру, ветви качаются 📎 park.jpg",
        aiReply: "**Кадр ожил** · листья кружатся на ветру",
        sample: {
          src: "/images/model-landings/seedance-2-0/autumn-alley.webp",
          alt: "Кадр из ролика: жёлтые листья кружатся на осенней аллее со скамейкой",
          width: 960,
          height: 960,
          video: {
            src: "/videos/model-landings/seedance-2-0/autumn-alley.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Seedance 2.0?",
        answer:
          "Seedance 2.0 — мультимодальная модель ByteDance для генерации видео: работает по текстовому описанию и по загруженному изображению, добавляет звук. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Чем Seedance 2.0 отличается от версии Fast?",
        answer:
          "Fast — та же модель в ускоренном варианте: дешевле и быстрее, но с чуть меньшей проработкой кадра. Обе версии доступны в GIPITI — начните с Fast и повторите удачный кадр в обычной.",
      },
      {
        question: "Можно ли сделать ролик из своей картинки?",
        answer:
          "Да. Прикрепите изображение и опишите движение — модель оживит кадр. Без вложения она сгенерирует видео по одному текстовому описанию.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
      { name: "Seedance 2.0 Fast", tag: "Видео", slug: SEEDANCE_FAST_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      { name: "Seedream 4.5", tag: "Изображения", slug: SEEDREAM_45_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: SEEDANCE_FAST_SLUG,
    updatedAt: "2026-12-31",
    modelId: "seedance-2.0-fast",
    name: "Seedance 2.0 Fast",
    vendor: "ByteDance",
    accent: "warm",
    badge: "ByteDance · Быстро и дешевле · Видео",
    h1Top: "Seedance 2.0 Fast —",
    h1Gradient: "быстрая генерация видео",
    sub: `Seedance 2.0 Fast (Сиданс) — ускоренная версия Seedance 2.0 — уже в GIPITI: те же возможности по тексту и картинке, только быстрее и дешевле. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Seedance 2.0 Fast",
    metaTitle: "Seedance 2.0 Fast — быстрая генерация видео | GIPITI",
    metaDescription:
      "Seedance 2.0 Fast (Сиданс) в GIPITI — быстрая и недорогая генерация видео по тексту или из изображения. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Бумажный самолётик летит через светлый офис, камера летит следом, люди оборачиваются, 9:16",
      aiIntro: "Черновик готов — если нравится, повторим в обычной версии:",
      aspect: "9:16",
      resultCaption: "Самолётик летит через офис · 9:16",
      resultMeta: "5 секунд · 9:16",
      sample: {
        src: "/images/model-landings/seedance-2-0-fast/paper-plane.webp",
        alt: "Кадр из ролика: бумажный самолётик летит через светлый офис",
        width: 720,
        height: 1280,
        video: {
          src: "/videos/model-landings/seedance-2-0-fast/paper-plane.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "zap",
        title: "Быстрее и дешевле",
        text: "Та же модель в ускоренном режиме: ролик приходит раньше и стоит меньше — удобно проверять идеи пачками.",
      },
      imageInputBenefit,
      aspectBenefit,
      vpnBenefit,
    ],
    steps: buildVideoSteps("Seedance 2.0 Fast"),
    audience: [
      {
        title: "Черновики и тесты",
        text: "Проверить сцену и ракурс, прежде чем запускать старшую модель.",
        userMessage:
          "Дрон облетает старинную башню на закате, вокруг кружат птицы",
        aiReply: "**Черновик** · облёт башни на закате",
        sample: {
          src: "/images/model-landings/seedance-2-0-fast/tower-orbit.webp",
          alt: "Кадр из ролика: старинная башня на фоне закатного неба, вокруг летают птицы",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-0-fast/tower-orbit.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Соцсети каждый день",
        text: "Поток коротких роликов под ленту без заметных затрат.",
        userMessage:
          "Город с высоты на рассвете: крыши, туман и первые лучи солнца, камера плавно поднимается, 9:16",
        aiReply: "**Ролик 9:16** · крыши в тумане на рассвете",
        sample: {
          src: "/images/model-landings/seedance-2-0-fast/roofs-sunrise.webp",
          alt: "Кадр из ролика: городские крыши в тумане на рассвете с высоты",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/seedance-2-0-fast/roofs-sunrise.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Первое знакомство",
        text: "Понять, как формулировать запрос к видеомодели, — на недорогих попытках.",
        userMessage:
          "Свеча горит в тёмной комнате, пламя колышется, тёплые блики на старых книгах",
        aiReply: "**Ролик** · пламя свечи в темноте",
        sample: {
          src: "/images/model-landings/seedance-2-0-fast/candle-books.webp",
          alt: "Кадр из ролика: горящая свеча и старинная книга в тёмной комнате",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/seedance-2-0-fast/candle-books.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Seedance 2.0 Fast?",
        answer:
          "Seedance 2.0 Fast — ускоренная версия Seedance 2.0: генерирует видео по тексту или из изображения быстрее и дешевле обычной. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Что теряется по сравнению с обычной версией?",
        answer:
          "Сцены с быстрым движением и мелкими деталями обычная версия прорабатывает аккуратнее. Для черновиков, проверки идей и повседневного контента разницы почти не видно.",
      },
      mediaHistoryFaq,
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      {
        name: "Seedance 2.6 Flash",
        tag: "Видео",
        slug: SEEDANCE_26_FLASH_SLUG,
      },
      { name: "Seedance 2.0", tag: "Видео", slug: SEEDANCE_SLUG },
      { name: "Kling 2.5 Turbo", tag: "Видео", slug: KLING_25_TURBO_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Seedream 4.5", tag: "Изображения", slug: SEEDREAM_45_SLUG },
    ]),
  },
];
