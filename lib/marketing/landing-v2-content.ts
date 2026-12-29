/**
 * Copy and media of the new home page (`components/landing-v2/*`).
 *
 * Counts, prices and bonuses come from the catalog and the billing constants,
 * so the page cannot drift from what the product does. The five example answers
 * and the window answers are hand-written and live in one object,
 * `landingV2Examples`: they are to be replaced with real model output.
 */

import { TOPUP_MIN_MAJOR_UNITS } from "@/lib/billing/constants";
import {
  type HomeFaqItem,
  NEW_USER_BONUS_UP_TO_RU,
  SUBSCRIPTION_PRICE_RU,
} from "@/lib/marketing/landing-content";
import {
  catalogModelCountFloor,
  catalogProviderCount,
} from "@/lib/marketing/models-catalog";

const formatRub = (amountRub: number): string => `${amountRub}\u00a0₽`;

const IMAGE_ROOT = "/images/model-landings";
const VIDEO_ROOT = "/videos/model-landings";

export type LandingImage = { src: string; alt: string };

export type LandingVideo = { src: string; poster: string; label: string };

const video = (folder: string, name: string, label: string): LandingVideo => ({
  src: `${VIDEO_ROOT}/${folder}/${name}.mp4`,
  poster: `${IMAGE_ROOT}/${folder}/${name}.webp`,
  label,
});

export const landingV2Header = {
  brand: "GIPITI",
  navLabel: "Главное меню",
  links: [
    { label: "Модели", href: "/models" },
    { label: "Возможности", href: "#tour" },
    { label: "Цены", href: "#price" },
    { label: "Вопросы", href: "#faq" },
  ],
  login: "Войти",
  register: "Начать бесплатно",
  openMenu: "Открыть меню",
  closeMenu: "Закрыть меню",
  menuTitle: "Навигация по сайту",
};

export const landingV2Hero = {
  title: "Все нейросети в\u00a0одном чате, без\u00a0VPN",
  lead: "ChatGPT, Claude, Gemini, картинки и видео. Оплата ",
  leadDesktop: "в рублях картами МИР, Visa и Mastercard.",
  leadMobile: "картой МИР.",
  fieldLabel: "Ваш запрос",
  placeholder: "Спросите или опишите картинку",
  attach: "Прикрепить файл после регистрации",
  submit: "Попробовать бесплатно",
  tabsLabel: "Примеры задач",
  note: `${NEW_USER_BONUS_UP_TO_RU.replace("до", "До")} бонусов, карта не нужна`,
};

export type LandingTaskId = "text" | "image" | "video" | "file";

export type LandingTask = {
  id: LandingTaskId;
  tab: string;
  /** The chat's title in the window's sidebar. */
  chatTitle: string;
  modelId: string;
  modelName: string;
  prompt: string;
};

export const landingV2Tasks: readonly LandingTask[] = [
  {
    id: "text",
    tab: "Текст",
    chatTitle: "План переезда",
    modelId: "gpt-6.2-sol",
    modelName: "GPT-6.2 Sol",
    prompt: "Составь план переезда на две недели",
  },
  {
    id: "image",
    tab: "Картинка",
    chatTitle: "Домик у озера",
    modelId: "nano-banana-3",
    modelName: "Nano Banana 3",
    prompt:
      "Деревянный домик на берегу горного озера на рассвете, туман над водой",
  },
  {
    id: "video",
    tab: "Видео",
    chatTitle: "Лошадь на снегу",
    modelId: "kling-4.5",
    modelName: "Kling 4.5",
    prompt:
      "Белая лошадь скачет по кромке зимнего поля, низкое солнце, камера летит рядом",
  },
  {
    id: "file",
    tab: "Файл",
    chatTitle: "Смета на ремонт",
    modelId: "sonnet-5.6",
    modelName: "Claude Sonnet 5.6",
    prompt: "Проверь смету на ремонт: нет ли здесь лишнего",
  },
];

/** The tab the page opens on: the picture, so that the first screen shows one. */
export const LANDING_V2_DEFAULT_TASK_INDEX = 1;

export const landingV2Window = {
  sidebarLabel: "Пример бокового меню",
  newChat: "Новый чат",
  projects: "Проекты",
  library: "Библиотека промптов",
  today: "Сегодня",
  account: "Ваш аккаунт",
  composerPlaceholder: "Отправить сообщение…",
};

/** A button that puts `prompt` into the field at the top of the page. */
export type LandingRepeat = {
  prompt: string;
  modelId: string;
  modelName: string;
};

/**
 * EXAMPLE OUTPUT, hand-written. Everything here stands for what a model
 * answered and is to be replaced with real output.
 */
export const landingV2Examples = {
  window: {
    text: {
      intro: "Начните с вещей, которыми не пользуетесь каждый день.",
      steps: [
        {
          label: "Дни 1–4.",
          text: "Разобрать шкафы, отдать лишнее, заказать коробки.",
        },
        {
          label: "Дни 5–9.",
          text: "Упаковать книги, посуду и зимние вещи.",
        },
        {
          label: "Дни 10–12.",
          text: "Перенести интернет, предупредить соседей, вызвать машину.",
        },
        { label: "Дни 13–14.", text: "Собрать кухню и технику, переехать." },
      ],
    },
    image: {
      src: `${IMAGE_ROOT}/nano-banana-3/mountain-lake-cabin.webp`,
      alt: "Домик на берегу горного озера",
    } satisfies LandingImage,
    video: video("kling-4-5", "white-horse-snow", "Белая лошадь на снегу"),
    file: {
      attachment: "Смета на ремонт.pdf",
      question: "Проверь, нет ли здесь лишнего",
      intro: "Три строки стоит обсудить с подрядчиком.",
      steps: [
        {
          label: "Строка 7.",
          text: "Грунтовка посчитана дважды: здесь и внутри покраски.",
        },
        {
          label: "Строка 12.",
          text: "Вывоз мусора указан без объёма, спросите сколько машин.",
        },
        {
          label: "Строка 18.",
          text: "Плитки заложено на 25% больше площади, обычно хватает 10%.",
        },
      ],
    },
  },
  tasks: {
    contract: {
      question: "На что обратить внимание?",
      highlights: [
        "4.2. Плата изменяется не чаще раза в год",
        "6.1. Платёж возвращается в течение 30 дней",
        "8.3. Штраф в размере двух платежей",
      ],
      points: [
        {
          clause: "Пункт 4.2",
          text: "Аренду могут поднять раз в год, согласовывать не обязаны.",
          short: "Аренду могут поднять",
          number: "4.2",
        },
        {
          clause: "Пункт 6.1",
          text: "Обеспечительный платёж вернут только через 30 дней.",
          short: "Залог вернут через 30 дней",
          number: "6.1",
        },
        {
          clause: "Пункт 8.3",
          text: "Съедете раньше срока, заплатите два платежа.",
          short: "Штраф за выезд: два платежа",
          number: "8.3",
        },
      ],
    },
    picture: {
      src: `${IMAGE_ROOT}/nano-banana-3/lemonade-poster.webp`,
      alt: "Постер лимонада с заголовком «Свежее лето»",
    } satisfies LandingImage,
    clip: {
      ...video("kling-4-5", "perfume-orbit", "Камера объезжает флакон духов"),
      photoAlt: "Фото флакона духов",
      photoCaption: "Фото товара",
    },
    letter: {
      request:
        "Напиши соседям сверху, что их ремонт мешает спать ребёнку. Вежливо, но твёрдо",
      requestShort: "Попроси соседей не шуметь днём. Вежливо, но твёрдо",
      answer: [
        "Здравствуйте! Мы живём под вами, и днём с часу до трёх у нас спит маленький ребёнок. Последние две недели в это время работает перфоратор.",
        "Можно ли перенести шумные работы на утро или после трёх? Если удобно, давайте договоримся о времени: мой номер ниже.",
      ],
    },
    search: {
      question: "Что нужно для загранпаспорта на 10 лет?",
      checklist: [
        "Заявление на Госуслугах",
        "Паспорт РФ",
        "Фотография",
        "Старый загранпаспорт, если есть",
      ],
      answer:
        "Заявление на Госуслугах, паспорт РФ, фотография и старый загранпаспорт, если он ещё действует. Пошлину и сроки лучше сверить на странице услуги.",
      sources: ["gosuslugi.ru", "мвд.рф"],
    },
  },
};

export const landingV2Developers = {
  label: "Чьи модели внутри",
  /** Shown with their logos; the fourth is hidden on phones. */
  featured: [
    { provider: "openai", name: "OpenAI" },
    { provider: "anthropic", name: "Anthropic" },
    { provider: "google", name: "Google" },
    { provider: "xai", name: "xAI" },
  ] as const,
  andMore: "и ещё ",
  /** After the desktop (four logos) and the phone (three) count. */
  restDesktop: catalogProviderCount - 4,
  restMobile: catalogProviderCount - 3,
  tail: ` разработчиков, всего больше ${catalogModelCountFloor} моделей. `,
  link: "Посмотреть все",
};

export const landingV2Russia = {
  title: "Удобно из России",
  vpn: { title: "Работает без\u00a0VPN", site: "gipiti.ru", state: "Открыто" },
  payment: {
    title: "Оплата в\u00a0рублях",
    cards: ["МИР", "Visa", "Mastercard"],
    topupOnly: "СБП для пополнений",
  },
  charges: {
    title: "Каждое списание видно в\u00a0кабинете",
    rows: [
      { model: "Claude Sonnet 5.6", amount: "1,5\u00a0₽" },
      { model: "Nano Banana 3", amount: "7\u00a0₽" },
    ],
    /** Its price is the calculator's. */
    videoModel: "Kling 4.5",
  },
  support: {
    title: "Поддержка 24/7 на\u00a0русском",
    question: "Не пришёл код на почту",
    answer: "Отправили ещё раз, проверьте",
  },
};

export const landingV2TasksSection = {
  title: "С чем приходят чаще всего",
  lead: "Пишете задачу обычными словами, получаете готовый результат.",
  repeat: "Сделать так же",
  contract: {
    title: "Разобрать договор",
    text: "Прикрепите PDF и спросите, на чём можно потерять деньги. Ответ со ссылками на пункты.",
    repeat: {
      prompt:
        "Прочитай договор и выпиши пункты, на которых я могу потерять деньги",
      modelId: "sonnet-5.6",
      modelName: "Claude Sonnet 5.6",
    } satisfies LandingRepeat,
  },
  picture: {
    title: "Сделать картинку для объявления",
    text: "«Постер крафтового лимонада, жёлтый фон, заголовок “Свежее лето”». Русский текст сразу на картинке.",
    repeat: {
      prompt:
        "Постер крафтового лимонада, жёлтый фон, крупный заголовок «Свежее лето»",
      modelId: "nano-banana-3",
      modelName: "Nano Banana 3",
    } satisfies LandingRepeat,
  },
  clip: {
    title: "Снять ролик из фото товара",
    text: "«Камера медленно объезжает флакон, блики скользят по стеклу». Пять секунд со звуком, без студии.",
    repeat: {
      prompt: "Камера медленно объезжает флакон, блики скользят по стеклу",
      modelId: "kling-4.5",
      modelName: "Kling 4.5",
    } satisfies LandingRepeat,
  },
  letter: {
    title: "Написать трудное письмо",
    text: "Попросите короче, мягче или официальнее, пока не станет как надо.",
    repeat: {
      prompt:
        "Напиши соседям сверху, что их ремонт мешает спать ребёнку. Вежливо, но твёрдо",
      modelId: "gpt-6.2-sol",
      modelName: "GPT-6.2 Sol",
    } satisfies LandingRepeat,
  },
  search: {
    title: "Найти свежее в интернете",
    text: "Чат сам открывает страницы и показывает, откуда взял ответ.",
    modelLabel: "Любая модель",
    modelLabelTail: " с поиском",
    repeat: {
      prompt: "Что нужно для загранпаспорта на 10 лет?",
      modelId: "gpt-6.2-sol",
      modelName: "GPT-6.2 Sol",
    } satisfies LandingRepeat,
  },
};

export const landingV2More = {
  title: "И ещё в этом же чате",
  photo: {
    title: "Правит ваши фото",
    text: "«Покажи эту комнату с зелёным диваном вместо серого»",
    before: {
      src: `${IMAGE_ROOT}/flux-3-image/living-room.webp`,
      alt: "Гостиная с серым диваном",
    } satisfies LandingImage,
    after: {
      src: `${IMAGE_ROOT}/flux-3-image/green-sofa.webp`,
      alt: "Та же гостиная с зелёным диваном",
    } satisfies LandingImage,
  },
  files: {
    title: "Держит файлы в проектах",
    text: "Загрузили один раз, и чаты их помнят.",
    items: ["План квартиры.pdf", "Смета.pdf"],
  },
  voice: {
    title: "Слушает вас",
    text: "Говорите, а текст появляется в поле.",
  },
  documents: {
    title: "Собирает документы",
    text: "Отдаёт готовым файлом.",
    items: ["Презентация.pptx", "Договор.docx", "Расходы.csv"],
  },
  memory: {
    title: "Помнит о вас",
    text: "Память можно посмотреть и стереть.",
    items: ["Живу в Казани", "Работаю бухгалтером", "Отвечай коротко"],
  },
  code: {
    title: "Пишет и объясняет код",
    text: "Найдёт ошибку, предложит решение и расскажет, почему так.",
    comment: "// складываем заказы по месяцам",
    body: `for (const order of orders) {
  const month = order.date.slice(0, 7);
  total[month] = (total[month] ?? 0) + order.sum;
}`,
  },
};

export type LandingModel = {
  modelId: string;
  name: string;
  note: string;
  /** A sample picture; without one the maker's logo is shown. */
  image?: string;
  /** Whose logo stands in for a picture. */
  provider?: "openai" | "anthropic" | "google" | "deepseek" | "xai";
};

const MODEL_COLUMNS: readonly { title: string; models: LandingModel[] }[] = [
  {
    title: "Текст и код",
    models: [
      {
        modelId: "gpt-6.2-sol",
        name: "GPT-6.2 Sol",
        note: "Вопросы, тексты, фото и PDF",
        provider: "openai",
      },
      {
        modelId: "sonnet-5.6",
        name: "Claude Sonnet 5.6",
        note: "Длинные документы, живой язык",
        provider: "anthropic",
      },
      {
        modelId: "gemini-4-neon",
        name: "Gemini 4 Neon",
        note: "Большие объёмы текста",
        provider: "google",
      },
      {
        modelId: "deepseek-v4-pro",
        name: "DeepSeek V4 Pro",
        note: "Расчёты и логика недорого",
        provider: "deepseek",
      },
      {
        modelId: "grok-4.7",
        name: "Grok 4.7",
        note: "Беседа и прямые ответы",
        provider: "xai",
      },
    ],
  },
  {
    title: "Картинки",
    models: [
      {
        modelId: "nano-banana-3",
        name: "Nano Banana 3",
        note: "Рисует и правит ваши фото",
        image: `${IMAGE_ROOT}/nano-banana-3/whale-lanterns-illustration.webp`,
      },
      {
        modelId: "gpt-image-2.6-flare",
        name: "GPT Image 2.6",
        note: "Посты и карточки товара",
        image: `${IMAGE_ROOT}/gpt-image-2-6-flare/pancakes.webp`,
      },
      {
        modelId: "flux-3.1-image",
        name: "Flux 3.1 Image",
        note: "Фотореализм и портреты",
        image: `${IMAGE_ROOT}/flux-3-1-image/rainy-old-town-street.webp`,
      },
      {
        modelId: "seedream-5.5",
        name: "Seedream 5.5",
        note: "Афиши с русским текстом",
        image: `${IMAGE_ROOT}/seedream-5-5/jazz-poster.webp`,
      },
      {
        modelId: "recraft-v4.1-flash",
        name: "Recraft V4.1",
        note: "Иллюстрации и графика",
        image: `${IMAGE_ROOT}/recraft-v4-1-flash/paper-collage.webp`,
      },
    ],
  },
  {
    title: "Видео",
    models: [
      {
        modelId: "kling-4.5",
        name: "Kling 4.5",
        note: "Из текста и фото, до 1080p",
        image: `${IMAGE_ROOT}/kling-4-5/potter-vase.webp`,
      },
      {
        modelId: "veo-3.1",
        name: "Veo 3.1",
        note: "До 8 секунд в 1080p",
        provider: "google",
      },
      {
        modelId: "seedance-2.6",
        name: "Seedance 2.6",
        note: "Сцены с движением камеры",
        image: `${IMAGE_ROOT}/seedance-2-6/sailing-ship-storm.webp`,
      },
      {
        modelId: "muse-video-2.0",
        name: "Meta Muse Video 2.0",
        note: "Готов меньше чем за минуту",
        image: `${IMAGE_ROOT}/meta-muse-video-2-0/tram-rainy-evening.webp`,
      },
      {
        modelId: "flux-3.1-video",
        name: "Flux 3.1 Video",
        note: "Пейзажи и макросъёмка",
        image: `${IMAGE_ROOT}/flux-3-1-video/viaduct-train-sunrise.webp`,
      },
    ],
  },
];

export const landingV2Models = {
  title: "Какие нейросети внутри",
  lead: "Меняйте модель под задачу. Отдельно платить за каждую не нужно. ",
  catalog: "Весь каталог",
  columns: MODEL_COLUMNS,
};

export const landingV2Price = {
  title: "Сколько это стоит",
  price: SUBSCRIPTION_PRICE_RU,
  period: "в месяц",
  lead: "Вся сумма приходит вам на баланс. Каждый запрос списывает свою цену, и это видно в кабинете.",
  points: [
    "Все модели, картинки, видео и поиск",
    "Отменить можно в любой момент",
    "Остаток не переносится на следующий месяц",
    `Можно и без подписки: пополнение от ${formatRub(TOPUP_MIN_MAJOR_UNITS)}`,
  ],
  calculator: {
    title: `На что хватит ${SUBSCRIPTION_PRICE_RU}`,
    perItem: "за штуку",
    left: "Останется на балансе",
    missing: "Нужно пополнить",
    note: "Цены примерные, по обычным запросам. Длинная переписка и большие файлы стоят дороже, простые вопросы дешевле рубля.",
  },
  bonusTitle: `Начните с подарка ${NEW_USER_BONUS_UP_TO_RU}`,
  bonusSteps: {
    welcome: "после регистрации",
    email: "если подтвердить почту",
    quiz: "за короткий опрос",
  },
  bonusAction: "Начать бесплатно",
};

export const landingV2Faq: { title: string; items: HomeFaqItem[] } = {
  title: "Частые вопросы",
  items: [
    {
      question: "Это настоящий ChatGPT?",
      answer:
        "Модели те же, от OpenAI. Сам чат наш: мы передаём ваш запрос модели и возвращаем ответ. Так же устроены Claude, Gemini и остальные.",
    },
    {
      question: "Чем можно платить?",
      answer:
        "Подписку и пополнения можно оплатить картой МИР, Visa или Mastercard. СБП доступна только для пополнения баланса.",
    },
    {
      question: "Что будет, когда закончится баланс?",
      answer: `Чат попросит пополнить его, сам он ничего не спишет. Пополнить можно от ${formatRub(TOPUP_MIN_MAJOR_UNITS)}, эти деньги хранятся 180 дней. Бонусы не сгорают.`,
    },
    {
      question: "Почему цена запроса разная?",
      answer:
        "Модели стоят по-разному, а длинный файл дороже короткого вопроса. Каждое списание видно в личном кабинете.",
    },
    {
      question: "Как отменить подписку?",
      answer:
        "В личном кабинете, в любой момент. Она действует до конца оплаченного месяца, потом остаток подписки сгорит, а пополнения и бонусы останутся.",
    },
  ],
};

export const landingV2Final = {
  title: "Попробуйте на своей задаче",
  lead: `${NEW_USER_BONUS_UP_TO_RU.replace("до", "До")} бонусов, карта не нужна.`,
  action: "Начать бесплатно",
};

export const landingV2Footer = {
  brand: "GIPITI",
  about:
    "Джипити, Гипити: нейросети для текста, картинок, видео и кода в одном чате.",
  owner: "ИП Рябков Виктор Александрович",
  registration: "ОГРНИП 322784700075522",
  supportEmail: "support@gipiti.ru",
  modelsLabel: "Модели",
  modelLinks: [
    { label: "Нейросети для текста", href: "/models/text" },
    { label: "Для изображений", href: "/models/image-generation" },
    { label: "Для видео", href: "/models/video-generation" },
    { label: "Для кода", href: "/models/code" },
  ],
  serviceLabel: "Сервис",
  documentsLabel: "Документы",
  pricing: "Цены",
  blog: "Блог",
  docs: "Документация",
  documents: [
    { label: "Оферта", href: "/legal/offer" },
    { label: "Политика данных", href: "/legal/privacy" },
    { label: "Реквизиты", href: "/legal/requisites" },
    { label: "Поддержка", href: "/legal/support" },
  ],
};
