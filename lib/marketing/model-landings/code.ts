/** Landing for the code category: OpenAI GPT-Codex 5.3. */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import {
  buildSteps,
  CODEX_SLUG,
  DEEPSEEK_SLUG,
  GPT6_SOL_SLUG,
  GROK_SLUG,
  priceFaq,
  SONNET_SLUG,
  vpnBenefit,
  vpnFaq,
} from "./shared";
import type { LandingFaqItem, ModelLanding } from "./types";

const codeFilesFaq: LandingFaqItem = {
  question: "Можно ли прикрепить файл с кодом?",
  answer:
    "Да. Прикрепите файл или вставьте фрагмент прямо в чат — модель прочитает его целиком, объяснит логику и предложит правки. Ответы и комментарии — на русском.",
};

export const codeLandings: ModelLanding[] = [
  {
    kind: "text",
    slug: CODEX_SLUG,
    updatedAt: "2026-11-22",
    modelId: "gpt-codex-5.3",
    name: "GPT-Codex 5.3",
    vendor: "OpenAI",
    accent: "emerald",
    badge: "OpenAI · Специализированная модель · Код",
    h1Top: "GPT-Codex 5.3 —",
    h1Gradient: "нейросеть для кода на русском",
    sub: `Специализированная модель OpenAI для программирования уже в GIPITI — пишет, отлаживает и объясняет код, помогает разобраться в чужом проекте. Без VPN, на русском, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать GPT-Codex 5.3",
    metaTitle: "GPT-Codex 5.3 — нейросеть для написания кода | GIPITI",
    metaDescription: `GPT-Codex 5.3 в GIPITI — модель OpenAI для кода: генерация, отладка и рефакторинг с объяснениями на русском. Без VPN, оплата российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    heroChat: {
      userMessage:
        "Вот функция расчёта корзины — перепиши её и покрой тестами 📄 cart.ts",
      aiIntro: "Переписал функцию и добавил тесты. Что изменилось:",
      aiBullets: [
        "**Ранние возвраты** вместо трёх вложенных условий",
        "**Скидка и налог** вынесены в отдельные чистые функции",
        "**8 тестов** на граничные случаи — включая пустую корзину",
      ],
    },
    benefits: [
      {
        icon: "code",
        title: "Заточена под код",
        text: "Codex специализирована на программировании: пишет функции целиком, держится стиля проекта и не переписывает то, о чём её не просили.",
      },
      {
        icon: "sparkles",
        title: "Находит причину бага",
        text: "Вставьте файл и опишите симптом — модель пройдёт по логике, назовёт причину и предложит исправление с объяснением, почему так.",
      },
      {
        icon: "file-text",
        title: "Разбирает чужие проекты",
        text: "Прикрепите файл или вставьте фрагмент: получите объяснение, что здесь происходит и как это менять, ничего не сломав.",
      },
      vpnBenefit,
    ],
    steps: buildSteps(
      "GPT-Codex 5.3",
      "Вставьте код или прикрепите файл и опишите задачу — на русском."
    ),
    audience: [
      {
        title: "Разработчики",
        text: "Фичи, рефакторинг и тесты: от быстрого фикса до разбора незнакомого модуля.",
        userMessage:
          "Перепиши этот компонент на хуки и добавь типы 📄 List.tsx",
        aiReply:
          "Готово: классовый компонент стал функциональным, состояние — на **useState**, пропсы типизированы…",
      },
      {
        title: "Аналитики и дата-инженеры",
        text: "SQL и Python по описанию задачи — вместе с объяснением результата.",
        userMessage:
          "Напиши SQL: топ-10 клиентов по выручке за квартал и их доля в общей сумме",
        aiReply:
          "Вот запрос с **оконной функцией** — доля считается через SUM() OVER () без второго прохода…",
      },
      {
        title: "Те, кто только учится",
        text: "Разбор ошибок и объяснение кода простыми словами — можно спрашивать сколько угодно.",
        userMessage:
          "Почему код падает с TypeError и что вообще такое undefined?",
        aiReply:
          "Ошибка в строке 12: **массив приходит пустым**, поэтому arr[0] — undefined. Разберём по шагам…",
      },
    ],
    faq: [
      {
        question: "Что такое GPT-Codex 5.3?",
        answer:
          "GPT-Codex 5.3 — специализированная модель OpenAI для работы с кодом: генерация, отладка и рефакторинг с продвинутыми рассуждениями. В GIPITI она доступна без VPN, с интерфейсом на русском языке и оплатой российскими картами.",
      },
      {
        question: "С какими языками программирования работает модель?",
        answer:
          "С популярными: JavaScript и TypeScript, Python, Go, Java, C#, PHP, Swift, SQL и другими. Объяснения при этом можно получать на русском — просто пишите запрос по-русски.",
      },
      {
        question: "Чем Codex отличается от GPT-6?",
        answer:
          "Codex заточена под код и лучше держится структуры проекта, а GPT-6 универсальнее и сильнее в тексте и документах. Обе модели доступны в GIPITI — переключайтесь в один клик прямо в чате.",
      },
      vpnFaq,
      priceFaq,
      codeFilesFaq,
    ],
    otherModels: [
      { name: "GPT-6 Sol", tag: "Текст", href: `/models/${GPT6_SOL_SLUG}` },
      { name: "Claude Sonnet 5", tag: "Текст", href: `/models/${SONNET_SLUG}` },
      { name: "Grok 4.5", tag: "Текст", href: `/models/${GROK_SLUG}` },
      {
        name: "DeepSeek V4 Pro",
        tag: "Текст",
        href: `/models/${DEEPSEEK_SLUG}`,
      },
    ],
  },
];
