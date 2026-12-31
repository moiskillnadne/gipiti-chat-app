/**
 * Landings for the Black Forest Labs image models — Flux 3 Image Klein, Flux 3
 * Image and Flux 2 Max. Klein has a three-option aspect picker (1:1 default,
 * 16:9, 9:16) and no multi-reference input, bounding boxes or 4K.
 *
 * Note: Flux 3 Image and Flux 2 Max take no generation settings — their API accepts only
 * width/height and the gateway silently ignores aspect ratio, so the copy
 * never promises format control and the FAQ says so outright. Flux 3 Image
 * does follow shape words in the prompt (a "wide 16:9" prompt came back
 * 1360 × 768, square prompts 1024 × 1024), which is what its FAQ describes.
 * Its "green sofa" tile is a real edit of the hero render.
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import {
  buildChips,
  buildImageSteps,
  chatIterationBenefit,
  sharedMediaFaq,
} from "./media-shared";
import {
  FLUX_3_IMAGE_KLEIN_SLUG,
  FLUX_3_IMAGE_SLUG,
  FLUX_31_IMAGE_SLUG,
  FLUX_31_VIDEO_SLUG,
  FLUX_SLUG,
  FLUX_VIDEO_SLUG,
  GPT_IMAGE_25_SUNBURST_SLUG,
  MAI_IMAGE_27_FLASH_SLUG,
  MINIMAX_H3_IMAGE_SLUG,
  NANO_BANANA_PRO_SLUG,
  RECRAFT_FLASH_SLUG,
  RECRAFT_SLUG,
  vpnBenefit,
} from "./shared";
import type { ModelLanding } from "./types";

export const bflImageLandings: ModelLanding[] = [
  {
    kind: "image",
    slug: FLUX_31_IMAGE_SLUG,
    updatedAt: "2026-12-11",
    modelId: "flux-3.1-image",
    name: "Flux 3.1 Image",
    vendor: "Black Forest Labs",
    accent: "violet",
    badge: "Black Forest Labs · Новинка · Изображения",
    h1Top: "Flux 3.1 Image —",
    h1Gradient: "новая нейросеть Black Forest Labs",
    sub: `Обновлённая модель Black Forest Labs уже в GIPITI — рисует по описанию на русском, правит готовые изображения и отдаёт кадр размером около 1 мегапикселя в трёх форматах. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Flux 3.1 Image",
    metaTitle: "Flux 3.1 Image — нейросеть для картинок от BFL | GIPITI",
    metaDescription:
      "Flux 3.1 Image в GIPITI — новая модель Black Forest Labs: генерация и правка изображений по описанию на русском, форматы 1:1, 16:9 и 9:16. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Узкая улочка старого европейского города после дождя в синий час: тёплые окна, мокрая брусчатка, велосипедист, 16:9",
      aiIntro: "Готово — **16:9**. Могу поменять время суток или погоду:",
      aspect: "16:9",
      resultCaption: "Старый город после дождя · синий час, велосипедист",
      resultMeta: "16:9 · около 1 Мп",
      sample: {
        src: "/images/model-landings/flux-3-1-image/rainy-old-town-street.webp",
        alt: "Мокрая брусчатка узкой улицы старого города в сумерках, слева светится пекарня, справа книжная лавка, по улице едет велосипедист — изображение, созданное Flux 3.1 Image в GIPITI",
        width: 1280,
        height: 731,
      },
    },
    benefits: [
      {
        icon: "sparkles",
        title: "Следующая ступень после Flux 3",
        text: "Обновление линейки Black Forest Labs: мелкие детали, фактуры и надписи на картинке, фотореализм и иллюстрации.",
      },
      {
        icon: "layers",
        title: "Рисует и правит",
        text: "Создайте кадр с нуля или прикрепите свой и попросите изменить деталь — переключаться между моделями для этого не нужно.",
      },
      {
        icon: "ratio",
        title: "Три формата кадра",
        text: "Квадрат 1:1, горизонтальный 16:9 и вертикальный 9:16 — выбираются перед генерацией. Размер кадра около 1 мегапикселя: хватает для соцсетей, карточек и презентаций.",
      },
      vpnBenefit,
    ],
    steps: buildImageSteps(
      "Flux 3.1 Image",
      "Опишите сцену и выберите формат — или прикрепите изображение и скажите, что в нём изменить."
    ),
    audience: [
      {
        title: "Интернет-магазины",
        text: "Предметные кадры для каталога и рекламы без студии, света и реквизита.",
        userMessage:
          "Керамическая кружка с кофе и маленький чайник для пуровера на светлом дубовом столе, мягкий свет из окна, минимализм",
        aiReply: "**Предметный кадр 1:1** · кружка и чайник на дубе",
        sample: {
          src: "/images/model-landings/flux-3-1-image/ceramic-mug-kettle.webp",
          alt: "Матовая керамическая кружка с кофе и маленький чайник на светлом деревянном столе у светлой стены",
          width: 900,
          height: 900,
        },
      },
      {
        title: "Блогеры и фотографы",
        text: "Вертикальные портреты и атмосферные кадры для сторис, Reels и обложек.",
        userMessage:
          "Портрет девушки в горчичном пальто на туманной осенней улице, естественный свет, 9:16",
        aiReply: "**Портрет 9:16** · горчичное пальто, осенний туман",
        sample: {
          src: "/images/model-landings/flux-3-1-image/mustard-coat-portrait.webp",
          alt: "Портрет девушки в горчичном пальто и светлом шарфе на туманной осенней улице среди опавших листьев",
          width: 600,
          height: 1050,
        },
      },
      {
        title: "Иллюстраторы и издатели",
        text: "Стилизованные иллюстрации и 3D-образы для обложек, статей и презентаций.",
        userMessage:
          "Изометрический 3D: крошечная уютная книжная лавка в разрезе, светящиеся окна, на прилавке кот, пастельные цвета",
        aiReply: "**Иллюстрация 1:1** · лавка с котом в разрезе",
        sample: {
          src: "/images/model-landings/flux-3-1-image/isometric-bookshop.webp",
          alt: "Изометрическая 3D-иллюстрация книжной лавки в разрезе с полками, розовым креслом, лестницей и рыжим котом на прилавке",
          width: 900,
          height: 900,
        },
      },
    ],
    faq: [
      {
        question: "Что такое Flux 3.1 Image?",
        answer:
          "Flux 3.1 Image — модель Black Forest Labs для генерации и редактирования изображений, новая версия после Flux 3 Image. В GIPITI она доступна без VPN, с промптом на русском и оплатой российскими картами.",
      },
      {
        question: "Чем Flux 3.1 Image отличается от Flux 3 Image?",
        answer:
          "Это более новая версия той же линейки. Flux 3 Image остаётся в GIPITI, как и Flux 2 Max: запустите один запрос на разных моделях и сравните результат на своей задаче.",
      },
      {
        question: "Какой размер и формат картинки?",
        answer:
          "Формат выбирается перед генерацией: 1:1, 16:9 или 9:16. Размер кадра около 1 мегапикселя — например, 1344 × 768 для 16:9. Если нужен более крупный файл, выберите модель с настройкой качества, например Nano Banana 3.",
      },
      {
        question: "Можно ли отредактировать свою картинку?",
        answer:
          "Да. Прикрепите изображение и опишите, что изменить — модель вернёт новую версию кадра в выбранном формате.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Flux 3 Image", tag: "Изображения", slug: FLUX_3_IMAGE_SLUG },
      { name: "Flux 3.1 Video", tag: "Видео", slug: FLUX_31_VIDEO_SLUG },
      {
        name: "MiniMax H3 Image",
        tag: "Изображения",
        slug: MINIMAX_H3_IMAGE_SLUG,
      },
      {
        name: "Nano Banana Pro",
        tag: "Изображения",
        slug: NANO_BANANA_PRO_SLUG,
      },
    ]),
  },
  {
    kind: "image",
    slug: FLUX_3_IMAGE_KLEIN_SLUG,
    updatedAt: "2026-11-22",
    modelId: "flux-3-image-klein",
    name: "Flux 3 Image Klein",
    vendor: "Black Forest Labs",
    accent: "teal",
    badge: "Black Forest Labs · Быстрая и недорогая · Изображения",
    h1Top: "Flux 3 Image Klein —",
    h1Gradient: "компактная быстрая модель BFL",
    sub: `Лёгкая версия Flux 3 от Black Forest Labs уже в GIPITI — рисует по описанию на русском и правит загруженные изображения, быстро и недорого. Квадрат, 16:9 или 9:16. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Flux 3 Image Klein",
    metaTitle: "Flux 3 Image Klein — быстрая нейросеть BFL | GIPITI",
    metaDescription:
      "Flux 3 Image Klein в GIPITI — компактная и недорогая модель Black Forest Labs для генерации и правки изображений, три формата кадра. Промпт на русском, без VPN.",
    heroMedia: {
      userMessage:
        "Деревянный причал на туманном горном озере на рассвете, розовое небо, отражение в воде, формат 16:9",
      aiIntro: "Готово. Могу сменить время суток или добавить лодку:",
      aspect: "16:9",
      resultCaption: "Причал на горном озере · рассветный туман",
      resultMeta: "Фотореализм · формат 16:9",
      sample: {
        src: "/images/model-landings/flux-3-image-klein/misty-jetty.webp",
        alt: "Деревянный причал уходит в туманное горное озеро на рассвете, розовое небо отражается в воде — изображение, созданное Flux 3 Image Klein в GIPITI",
        width: 1280,
        height: 723,
      },
    },
    benefits: [
      {
        icon: "zap",
        title: "Лёгкая модель — быстрый отклик",
        text: "Klein — компактная версия Flux 3 Image с открытыми весами: картинка появляется быстро, поэтому удобно пробовать формулировки одну за другой.",
      },
      {
        icon: "wallet",
        title: "Недорогие пробы",
        text: "Klein входит в число недорогих моделей изображений в GIPITI, поэтому идею можно проверить за несколько запросов, а удачный кадр потом повторить в Flux 3 Image.",
      },
      {
        icon: "ratio",
        title: "Квадрат, 16:9 и 9:16",
        text: "Три формата кадра на выбор: квадрат по умолчанию, широкий и вертикальный. Формат работает и при правках картинок.",
      },
      vpnBenefit,
    ],
    steps: buildImageSteps(
      "Flux 3 Image Klein",
      "Опишите сцену и выберите формат — или прикрепите изображение и скажите, что в нём изменить."
    ),
    audience: [
      {
        title: "Кафе и фуд-блоги",
        text: "Крупные планы блюд для меню, постов и тестов обложек — по десятку вариантов за раз.",
        userMessage:
          "Крупный план миски рамена: пар, мягкое яйцо, нори и зелёный лук, деревянный стол, тёплый свет, квадратный кадр",
        aiReply: "**Фото блюда** · рамен с яйцом и нори",
        sample: {
          src: "/images/model-landings/flux-3-image-klein/ramen.webp",
          alt: "Миска рамена с паром, половинкой яйца, листами нори и зелёным луком на деревянном столе рядом с палочками",
          width: 900,
          height: 900,
        },
      },
      {
        title: "Книжные магазины и интерьеры",
        text: "Широкие кадры помещений для сайта и афиш: настроение и свет без выезда на съёмку.",
        userMessage:
          "Старый книжный магазин: высокие деревянные стеллажи, библиотечная лестница, тёплые лампы, кресло, формат 16:9",
        aiReply: "**Интерьер** · книжный магазин, тёплый свет",
        sample: {
          src: "/images/model-landings/flux-3-image-klein/bookstore.webp",
          alt: "Интерьер старого книжного магазина с высокими деревянными стеллажами, передвижной лестницей, латунными лампами и зелёным креслом",
          width: 900,
          height: 508,
        },
      },
      {
        title: "Постеры и сторис",
        text: "Вертикальные иллюстрации под афишу или историю: один запрос, свой стиль.",
        userMessage:
          "Плоская постерная иллюстрация: ретро-паровоз на каменном виадуке среди заснеженных гор на рассвете, формат 9:16",
        aiReply: "**Постер 9:16** · паровоз на виадуке в горах",
        sample: {
          src: "/images/model-landings/flux-3-image-klein/mountain-train.webp",
          alt: "Иллюстрация в стиле ретро-постера: красный паровоз с вагонами едет по каменному виадуку среди заснеженных гор на фоне рассветного солнца",
          width: 506,
          height: 896,
        },
      },
    ],
    faq: [
      {
        question: "Что такое Flux 3 Image Klein?",
        answer:
          "Flux 3 Image Klein — компактная и быстрая модель Black Forest Labs с открытыми весами: создаёт изображения по тексту и правит загруженные. В GIPITI она доступна без VPN, с промптом на русском и оплатой российскими картами.",
      },
      {
        question: "Чем Klein отличается от Flux 3 Image?",
        answer:
          "Klein — облегчённая версия: быстрая и недорогая, а Flux 3 Image — флагман семейства. Для проб и серий вариантов удобнее Klein, для финального кадра стоит сравнить результат с Flux 3 Image. Обе модели есть в GIPITI.",
      },
      {
        question: "Какие форматы кадра можно выбрать?",
        answer:
          "Три: квадрат 1:1 (по умолчанию), 16:9 и 9:16. Выбранный формат действует и на правки загруженных изображений.",
      },
      {
        question: "Можно ли загрузить несколько референсов или выбрать 4K?",
        answer:
          "Нет. В GIPITI в Klein прикрепляется одно изображение для правки, а размер кадра определяется выбранным форматом, без настройки 4K и без раскладки объектов по рамкам.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Flux 3 Image", tag: "Изображения", slug: FLUX_3_IMAGE_SLUG },
      {
        name: "MAI-Image 2.7 Flash",
        tag: "Изображения",
        slug: MAI_IMAGE_27_FLASH_SLUG,
      },
      {
        name: "Recraft V4.1 Flash",
        tag: "Изображения",
        slug: RECRAFT_FLASH_SLUG,
      },
      { name: "Flux 2 Max", tag: "Изображения", slug: FLUX_SLUG },
    ]),
  },
  {
    kind: "image",
    slug: FLUX_3_IMAGE_SLUG,
    updatedAt: "2026-12-11",
    modelId: "flux-3-image",
    name: "Flux 3 Image",
    vendor: "Black Forest Labs",
    accent: "violet",
    badge: "Black Forest Labs · Предыдущее поколение · Изображения",
    h1Top: "Flux 3 Image —",
    h1Gradient: "генерация и правки в одной модели",
    sub: `Предыдущий флагман Black Forest Labs остался в GIPITI — рисует по описанию на русском и правит готовые изображения той же моделью, без ручных масок. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Flux 3 Image",
    metaTitle: "Flux 3 Image — нейросеть для картинок от BFL | GIPITI",
    metaDescription:
      "Flux 3 Image в GIPITI — предыдущий флагман Black Forest Labs: генерация изображений и точечные правки в одной модели, промпт на русском. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Скандинавская гостиная: серый диван, большое окно, растения в кадках, утренний свет",
      aiIntro: "Готово. Могу поменять любую деталь, **не трогая остальное**:",
      aspect: "1:1",
      resultCaption: "Скандинавская гостиная · утренний свет",
      resultMeta: "Фотореализм · интерьер",
      sample: {
        src: "/images/model-landings/flux-3-image/living-room.webp",
        alt: "Светлая скандинавская гостиная с серым диваном, большим окном и растениями — изображение, созданное Flux 3 Image в GIPITI",
        width: 1024,
        height: 1024,
      },
    },
    benefits: [
      {
        icon: "layers",
        title: "Рисует и редактирует",
        text: "Создайте картинку с нуля или прикрепите свою и попросите правку — Flux 3 Image делает и то и другое, переключаться между моделями не нужно.",
      },
      {
        icon: "wand",
        title: "Точечные правки без масок",
        text: "Поменяйте цвет дивана или уберите лишний предмет словами — выделять область вручную не нужно, остальная часть кадра остаётся как была.",
      },
      {
        icon: "sparkles",
        title: "Проверенный флагман прошлого поколения",
        text: "Главная модель Black Forest Labs осени 2026 года — следующая ступень после Flux 2 Max. Новее — Flux 3.1 Image.",
      },
      vpnBenefit,
    ],
    steps: buildImageSteps(
      "Flux 3 Image",
      "Опишите сцену — или прикрепите изображение и скажите, что в нём изменить."
    ),
    audience: [
      {
        title: "Дизайнеры интерьеров",
        text: "Показать клиенту варианты отделки и мебели на одном и том же кадре комнаты.",
        userMessage:
          "Покажи эту комнату с зелёным бархатным диваном вместо серого 📎 room.jpg",
        aiReply: "**Правка** · диван стал зелёным, комната та же",
        sample: {
          src: "/images/model-landings/flux-3-image/green-sofa.webp",
          alt: "Скандинавская гостиная с зелёным бархатным диваном у большого окна",
          width: 900,
          height: 900,
        },
      },
      {
        title: "Предметная съёмка",
        text: "Кадры для каталога и рекламы без студии, света и реквизита.",
        userMessage:
          "Флакон духов на мокром чёрном камне, капли воды, контровой свет",
        aiReply: "**Предметный кадр** · флакон на мокром камне",
        sample: {
          src: "/images/model-landings/flux-3-image/perfume-stone.webp",
          alt: "Стеклянный флакон духов на мокром чёрном камне с каплями воды в контровом свете",
          width: 900,
          height: 900,
        },
      },
      {
        title: "Иллюстраторы и издатели",
        text: "Иллюстрации к книгам и статьям в заданной технике — и правки по ним в том же чате.",
        userMessage:
          "Иллюстрация к сказке: лиса с фонарём идёт по зимнему лесу, гуашь",
        aiReply: "**Иллюстрация** · лиса с фонарём, гуашь",
        sample: {
          src: "/images/model-landings/flux-3-image/fox-lantern.webp",
          alt: "Гуашевая иллюстрация: лиса с фонарём идёт по ночному зимнему лесу",
          width: 900,
          height: 900,
        },
      },
    ],
    faq: [
      {
        question: "Что такое Flux 3 Image?",
        answer:
          "Flux 3 Image — флагманская модель Black Forest Labs для генерации и редактирования изображений, вышедшая в октябре 2026 года. Новее — Flux 3.1 Image, а эта модель остаётся в GIPITI. Здесь она доступна без VPN, с промптом на русском и оплатой российскими картами.",
      },
      {
        question: "Чем Flux 3 Image отличается от Flux 2 Max?",
        answer:
          "Flux 3 Image — новое поколение: одна модель и рисует, и редактирует, причём правит отдельные участки без ручных масок. Flux 2 Max остаётся сильным выбором для художественных стилей. Обе модели есть в GIPITI.",
      },
      {
        question: "Можно ли выбрать формат изображения?",
        answer:
          "В GIPITI у Flux 3 Image нет настроек формата — модель сама подбирает пропорции под запрос. Если нужен точный формат кадра, выберите Nano Banana или Seedream: там соотношение сторон задаётся перед генерацией.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Flux 3.1 Image", tag: "Изображения", slug: FLUX_31_IMAGE_SLUG },
      {
        name: "Flux 3 Image Klein",
        tag: "Изображения",
        slug: FLUX_3_IMAGE_KLEIN_SLUG,
      },
      { name: "Flux 2 Max", tag: "Изображения", slug: FLUX_SLUG },
      { name: "Flux 3 Video", tag: "Видео", slug: FLUX_VIDEO_SLUG },
      {
        name: "Nano Banana Pro",
        tag: "Изображения",
        slug: NANO_BANANA_PRO_SLUG,
      },
      { name: "Recraft v4.1 Pro", tag: "Изображения", slug: RECRAFT_SLUG },
    ]),
  },
  {
    kind: "image",
    slug: FLUX_SLUG,
    updatedAt: "2026-12-31",
    modelId: "flux-2-max",
    name: "Flux 2 Max",
    vendor: "Black Forest Labs",
    accent: "rose",
    badge: "Black Forest Labs · Художественные стили · Изображения",
    h1Top: "Flux 2 Max —",
    h1Gradient: "нейросеть для художественных картинок",
    sub: `Старшая модель Black Forest Labs уже в GIPITI — насыщенные художественные стили и высокая детализация по описанию на русском. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Flux 2 Max",
    metaTitle: "Flux 2 Max — нейросеть для генерации изображений | GIPITI",
    metaDescription:
      "Flux 2 Max в GIPITI — художественная генерация изображений от Black Forest Labs: стили, детализация и атмосфера. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Старый маяк в шторм, огромные волны, масляная живопись густыми мазками, золотой луч прорезает тёмные тучи",
      aiIntro: "Готово. Могу усилить стиль или сменить время суток:",
      aspect: "1:1",
      resultCaption: "Маяк в шторм · масляная живопись",
      resultMeta: "Художественный стиль · высокая детализация",
      sample: {
        src: "/images/model-landings/flux-2-max/storm-lighthouse.webp",
        alt: "Живопись маслом: маяк в шторм, волны разбиваются о камни, луч света прорезает тёмные тучи",
        width: 1024,
        height: 1024,
      },
    },
    benefits: [
      {
        icon: "palette",
        title: "Сильные художественные стили",
        text: "Масло, акварель, гравюра, ретро-постер, киноплёнка — Flux уверенно держит стиль целиком, а не только его отдельные признаки.",
      },
      {
        icon: "sparkles",
        title: "Высокая детализация",
        text: "Фактуры, свет и мелкие детали проработаны так, что картинку не стыдно поставить на обложку или напечатать.",
      },
      chatIterationBenefit,
      vpnBenefit,
    ],
    steps: buildImageSteps(
      "Flux 2 Max",
      "Опишите сцену и обязательно стиль: «масляная живопись», «ретро-постер», «плёночное фото»."
    ),
    audience: [
      {
        title: "Иллюстраторы и художники",
        text: "Референсы, концепты и наброски в выбранной технике — быстрее, чем искать на стоках.",
        userMessage:
          "Концепт персонажа: странница в развевающемся плаще с горящим фонарём, тушь и яркая акварель, белый фон",
        aiReply: "**Концепт** · странница с фонарём, тушь и акварель",
        sample: {
          src: "/images/model-landings/flux-2-max/lantern-wanderer.webp",
          alt: "Концепт персонажа тушью и акварелью: странница в развевающемся плаще с горящим фонарём",
          width: 900,
          height: 900,
        },
      },
      {
        title: "Издатели и авторы",
        text: "Обложки книг и иллюстрации к главам — в единой художественной манере.",
        userMessage:
          "Обложка для детектива без текста: силуэт в плаще под красным зонтом на мокрой ночной улице, неоновые отражения, стиль нуар",
        aiReply: "**Обложка** · красный зонт в ночном городе",
        sample: {
          src: "/images/model-landings/flux-2-max/noir-umbrella.webp",
          alt: "Нуарная сцена: силуэт в плаще под красным зонтом на мокрой ночной улице с неоновыми отражениями",
          width: 900,
          height: 900,
        },
      },
      {
        title: "Бренды и агентства",
        text: "Атмосферные визуалы для кампаний, когда нужен характер, а не сток.",
        userMessage:
          "Постер кофейни в стиле винтажного плаката 1950-х без текста: улыбающаяся женщина с чашкой кофе, сочная красно-кремовая гамма, крупные формы",
        aiReply: "**Постер** · винтаж 1950-х, тёплая гамма",
        sample: {
          src: "/images/model-landings/flux-2-max/retro-coffee.webp",
          alt: "Винтажный плакат: улыбающаяся женщина с чашкой кофе на фоне красно-кремовых лучей",
          width: 669,
          height: 668,
        },
      },
    ],
    faq: [
      {
        question: "Что такое Flux 2 Max?",
        answer:
          "Flux 2 Max — старшая модель для генерации изображений от Black Forest Labs: художественные стили, высокая детализация и выразительная композиция. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Можно ли выбрать формат изображения?",
        answer:
          "У Flux 2 Max нет настроек формата — модель сама подбирает пропорции под запрос. Если нужен конкретный формат кадра, выберите Nano Banana, GPT Image 2 или Seedream: там соотношение сторон настраивается.",
      },
      {
        question: "Чем Flux отличается от Nano Banana и GPT Image?",
        answer:
          "Flux сильнее в художественных стилях и атмосфере, а Nano Banana и GPT Image — в точном следовании описанию и редактировании готовых фото. Все три модели входят в одну подписку — сравните на своей задаче.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Flux 3 Image", tag: "Изображения", slug: FLUX_3_IMAGE_SLUG },
      {
        name: "Nano Banana Pro",
        tag: "Изображения",
        slug: NANO_BANANA_PRO_SLUG,
      },
      {
        name: "GPT Image 2.5 Sunburst",
        tag: "Изображения",
        slug: GPT_IMAGE_25_SUNBURST_SLUG,
      },
      { name: "Flux 3 Video", tag: "Видео", slug: FLUX_VIDEO_SLUG },
    ]),
  },
];
