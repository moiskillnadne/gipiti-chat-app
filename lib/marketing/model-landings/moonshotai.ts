/** Landings for the Moonshot AI text models: Kimi K3.1 Pro and Kimi K3 Fast. */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import {
  buildSteps,
  DEEPSEEK_SLUG,
  documentsBenefit,
  GEMINI_4_ARGON_SLUG,
  GEMINI_38_FLASH_SLUG,
  GPT6_SOL_SLUG,
  KIMI_K3_FAST_SLUG,
  KIMI_K31_PRO_SLUG,
  priceFaq,
  QWEN_38_MAX_PRIME_SLUG,
  QWEN_38_MAX_SLUG,
  sharedFaq,
  studentsAudience,
  vpnBenefit,
  vpnFaq,
} from "./shared";
import type { ModelLanding } from "./types";

export const moonshotaiLandings: ModelLanding[] = [
  {
    kind: "text",
    slug: KIMI_K31_PRO_SLUG,
    updatedAt: "2026-11-22",
    modelId: "kimi-k3.1-pro",
    name: "Kimi K3.1 Pro",
    vendor: "Moonshot AI",
    accent: "violet",
    badge: "Moonshot AI · Флагман · Текст",
    h1Top: "Kimi K3.1 Pro —",
    h1Gradient: "рассуждающий флагман Moonshot AI",
    sub: `Флагманская мультимодальная модель Moonshot AI уже в GIPITI — обдумывает каждый запрос, понимает изображения и держит в памяти около миллиона токенов. Без VPN, на русском, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Kimi K3.1 Pro",
    metaTitle: "Kimi K3.1 Pro — нейросеть Moonshot AI без VPN | GIPITI",
    metaDescription:
      "Kimi K3.1 Pro в GIPITI — флагман Moonshot AI: рассуждения перед каждым ответом, изображения и контекст около 1 млн токенов. Без VPN, оплата картами РФ.",
    heroChat: {
      userMessage:
        "Почему тест иногда падает на CI, а локально всегда зелёный? Вставил тест и код сервиса",
      aiIntro: "Продумал оба сценария. Причина — **гонка за общий ресурс**:",
      aiBullets: [
        "**На CI** тесты идут параллельно и делят одну временную папку",
        "**Локально** они запускаются по очереди, поэтому конфликта нет",
        "**Исправление** — своя временная папка на каждый тест через фикстуру",
      ],
    },
    benefits: [
      {
        icon: "sparkles",
        title: "Рассуждает перед каждым ответом",
        text: "У K3.1 Pro режим размышлений включён всегда: модель разбирает задачу по шагам и только потом отвечает — меньше поспешных выводов в коде, логике и расчётах.",
      },
      {
        icon: "layers",
        title: "Около миллиона токенов",
        text: "Длинный проект, переписка за год или пачка регламентов — модель обсуждает материал целиком и связывает детали из разных частей.",
      },
      {
        icon: "image",
        title: "Видит изображения",
        text: "Прикрепите схему архитектуры, скриншот интерфейса или фото страницы — Kimi учтёт картинку в своих рассуждениях.",
      },
      vpnBenefit,
    ],
    steps: buildSteps(
      "Kimi K3.1 Pro",
      "Текстом на русском — или прикрепите изображение, код или файл Word."
    ),
    audience: [
      {
        title: "Разработчики",
        text: "Трудные баги, архитектурные решения и ревью — там, где нужна не скорость, а продуманность.",
        userMessage:
          "Какую схему кэширования выбрать для каталога на 2 млн товаров?",
        aiReply:
          "Сравнил три варианта. Для вашей нагрузки лучше **кэш на чтение с инвалидацией по событию** — вот почему…",
      },
      {
        title: "Инженеры и архитекторы",
        text: "Разбор схем, диаграмм и технических документов со всеми взаимосвязями.",
        userMessage: "Где на этой схеме единая точка отказа? 📷 arch.png",
        aiReply:
          "Таких точек **две**: брокер сообщений без реплики и общий сервис авторизации…",
      },
      {
        title: "Исследователи",
        text: "Длинные цепочки рассуждений, проверка гипотез и работа с большими объёмами текста.",
        userMessage: "Есть ли противоречия между этими пятью статьями?",
        aiReply:
          "Да, в **оценке эффекта**: две работы считают его по медиане, три — по среднему, отсюда разница…",
      },
    ],
    faq: [
      {
        question: "Что такое Kimi K3.1 Pro?",
        answer:
          "Kimi K3.1 Pro — флагманская мультимодальная модель Moonshot AI, вышедшая 23 октября 2026 года. Она всегда рассуждает перед ответом, понимает изображения и работает с контекстом около миллиона токенов. В GIPITI доступна без VPN, на русском и с оплатой российскими картами.",
      },
      {
        question: "Чем Kimi K3.1 Pro отличается от Kimi K3 Fast?",
        answer:
          "K3 Fast — быстрая версия флагмана K3 для задач, где важна скорость. K3.1 Pro — флагман следующей версии, который продумывает каждый запрос: ответ приходит дольше, но получается взвешеннее. Обе модели доступны в GIPITI.",
      },
      {
        question: "Можно ли отключить рассуждения?",
        answer:
          "Нет — у Kimi K3.1 Pro размышление встроено и работает всегда. Если важнее скорость и цена, выберите быструю модель — например, Qwen 3.8 Flash или DeepSeek V4.1 Flash: они тоже рассуждают, но отвечают быстрее и дешевле.",
      },
      {
        question: "Можно ли прикреплять файлы?",
        answer:
          "Да, изображения и файлы Word — модель прочитает их прямо в чате. PDF лучше отправлять в Gemini, GPT-6 или Claude: они разбирают такие документы напрямую.",
      },
      vpnFaq,
      priceFaq,
    ],
    otherModels: [
      {
        name: "Kimi K3 Fast",
        tag: "Текст",
        href: `/models/${KIMI_K3_FAST_SLUG}`,
      },
      {
        name: "Qwen 3.8 Max Prime",
        tag: "Текст",
        href: `/models/${QWEN_38_MAX_PRIME_SLUG}`,
      },
      {
        name: "DeepSeek V4 Pro",
        tag: "Текст",
        href: `/models/${DEEPSEEK_SLUG}`,
      },
      {
        name: "Gemini 4 Argon",
        tag: "Текст",
        href: `/models/${GEMINI_4_ARGON_SLUG}`,
      },
    ],
  },
  {
    kind: "text",
    slug: KIMI_K3_FAST_SLUG,
    updatedAt: "2026-12-22",
    modelId: "kimi-k3-fast",
    name: "Kimi K3 Fast",
    vendor: "Moonshot AI",
    accent: "violet",
    badge: "Moonshot AI · Новинка · Текст",
    h1Top: "Kimi K3 Fast —",
    h1Gradient: "нейросеть Moonshot AI на русском",
    sub: `Быстрая версия флагмана Moonshot AI уже в GIPITI — длинные задачи по программированию и контекст на миллион токенов. Без VPN, на русском, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Kimi K3 Fast",
    metaTitle:
      "Kimi K3 Fast — нейросеть Moonshot AI на русском без VPN | GIPITI",
    metaDescription:
      "Kimi K3 Fast — быстрая версия флагмана Moonshot AI в GIPITI: программирование, длинные задачи и контекст до миллиона токенов. Без VPN, на русском, оплата российскими картами.",
    heroChat: {
      userMessage:
        "Разбери этот модуль на 3000 строк и предложи, как его разделить",
      aiIntro: "Прочитал целиком. **Три естественные границы**:",
      aiBullets: [
        "**Работа с API** — 11 функций, зависят только друг от друга",
        "**Форматирование** — чистые функции без состояния, выносятся первыми",
        "**Остальное** — тонкий слой, который свяжет две части",
      ],
    },
    benefits: [
      {
        icon: "code",
        title: "Заточена под длинный код",
        text: "Kimi K3 создавалась для многошаговой работы с кодом: держит цель на десятках правок и не забывает, что уже сделала.",
      },
      {
        icon: "layers",
        title: "Миллион токенов контекста",
        text: "Загрузите большой проект или объёмный свод документов — модель будет обсуждать его целиком, а не по кускам.",
      },
      documentsBenefit,
      vpnBenefit,
    ],
    steps: buildSteps("Kimi K3 Fast"),
    audience: [
      {
        title: "Разработчики",
        text: "Долгие задачи по коду: рефакторинг, миграции и разбор незнакомого проекта.",
        userMessage:
          "Перепиши этот класс на композицию и объясни каждое изменение",
        aiReply:
          "Разбил на три зависимости. Первая — **хранилище**: раньше класс сам ходил в базу, теперь…",
      },
      {
        title: "Технические писатели",
        text: "Документация по большому проекту — с опорой на исходный код, а не на догадки.",
        userMessage: "Опиши публичное API этого пакета для README",
        aiReply:
          "Публичных точек входа **семь**. Начну с основной — `createClient(options)`…",
      },
      studentsAudience,
    ],
    faq: [
      {
        question: "Что такое Kimi K3 Fast?",
        answer:
          "Kimi K3 Fast — быстрая версия флагманской модели Moonshot AI. Она рассчитана на длинные задачи по программированию и работу с большими объёмами текста: контекст модели — до миллиона токенов. В GIPITI доступна без VPN, на русском и с оплатой российскими картами.",
      },
      {
        question: "Можно ли прикреплять файлы?",
        answer:
          "Да, изображения и файлы Word — модель прочитает их прямо в чате. Для PDF лучше выбрать Gemini, GPT-6 или Claude: они разбирают такие документы напрямую.",
      },
      {
        question: "Когда лучше выбрать другую модель?",
        answer:
          "Если нужен разбор PDF или максимально глубокая аналитика — возьмите Claude Opus 5.6 или Gemini 3.8 Flash. Kimi K3 Fast сильна там, где важны длинный код и большой контекст.",
      },
      ...sharedFaq,
    ],
    otherModels: [
      {
        name: "Qwen 3.8 Max",
        tag: "Текст",
        href: `/models/${QWEN_38_MAX_SLUG}`,
      },
      {
        name: "DeepSeek V4 Pro",
        tag: "Текст",
        href: `/models/${DEEPSEEK_SLUG}`,
      },
      { name: "GPT-6 Sol", tag: "Текст", href: `/models/${GPT6_SOL_SLUG}` },
      {
        name: "Kimi K3.1 Pro",
        tag: "Текст",
        href: `/models/${KIMI_K31_PRO_SLUG}`,
      },
      {
        name: "Gemini 3.8 Flash",
        tag: "Текст",
        href: `/models/${GEMINI_38_FLASH_SLUG}`,
      },
    ],
  },
];
