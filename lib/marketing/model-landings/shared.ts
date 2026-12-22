/**
 * Copy blocks reused across model landings: slugs for cross-linking, shared
 * FAQ items, benefits, audience cards and the cross-catalog chip list.
 *
 * Image and video landings pull their own shared blocks from `media-shared.ts`
 * but reuse the slugs and the section copy defined here.
 */

import {
  NEW_USER_BONUS_BREAKDOWN_RU,
  NEW_USER_BONUS_SHORT_RU,
  NEW_USER_BONUS_UP_TO_RU,
} from "@/lib/marketing/landing-content";
import type {
  LandingAudienceCard,
  LandingBenefit,
  LandingFaqItem,
  LandingKind,
  LandingModelChip,
  LandingStep,
} from "./types";

// Text landings
export const GPT62_SOL_SLUG = "gpt-6-2-sol";
export const GPT63_ASTRA_SLUG = "gpt-6-3-astra";
export const GPT62_ASTRA_SLUG = "gpt-6-2-astra";
export const GPT61_SOL_SLUG = "gpt-6-1-sol";
export const GPT61_TERRA_SLUG = "gpt-6-1-terra";
export const GPT6_ASTRA_SLUG = "gpt-6-astra";
export const GPT6_SOL_SLUG = "gpt-6-sol";
export const GPT6_LUNA_SLUG = "gpt-6-luna";
export const SOL_SLUG = "gpt-5-6-sol";
export const TERRA_SLUG = "gpt-5-6-terra";
export const LUNA_SLUG = "gpt-5-6-luna";
export const GPT55_SLUG = "gpt-5-5";
export const CODEX_SLUG = "gpt-codex-5-3";
export const FABLE_52_SLUG = "claude-fable-5-2";
export const FABLE_51_SLUG = "claude-fable-5-1";
export const OPUS_56_SLUG = "claude-opus-5-6";
export const OPUS_55_SLUG = "claude-opus-5-5";
export const OPUS_5_SLUG = "claude-opus-5";
export const OPUS_48_SLUG = "claude-opus-4-8";
export const SONNET_56_SLUG = "claude-sonnet-5-6";
export const SONNET_55_SLUG = "claude-sonnet-5-5";
export const SONNET_SLUG = "claude-sonnet-5";
export const SONNET_46_SLUG = "claude-sonnet-4-6";
export const HAIKU_55_SLUG = "claude-haiku-5-5";
export const GEMINI_PRO_SLUG = "gemini-3-1-pro";
export const GEMINI_HELIUM_SLUG = "gemini-helium";
export const GEMINI_4_NEON_SLUG = "gemini-4-neon";
export const GEMINI_4_HYDROGEN_SLUG = "gemini-4-hydrogen";
export const GEMINI_4_CARBON_SLUG = "gemini-4-carbon";
export const GEMINI_4_ARGON_SLUG = "gemini-4-argon";
export const GEMINI_38_FLASH_SLUG = "gemini-3-8-flash";
export const GEMINI_37_FLASH_SLUG = "gemini-3-7-flash";
export const GEMINI_36_FLASH_SLUG = "gemini-3-6-flash";
export const GEMINI_35_FLASH_SLUG = "gemini-3-5-flash";
export const GEMINI_35_FLASH_LITE_SLUG = "gemini-3-5-flash-lite";
export const SONAR_SLUG = "perplexity-sonar";
export const GROK_47_SLUG = "grok-4-7";
export const GROK_46_SLUG = "grok-4-6";
export const GROK_SLUG = "grok-4-5";
export const GROK_43_SLUG = "grok-4-3";
export const DEEPSEEK_SLUG = "deepseek-v4-pro";
export const DEEPSEEK_FLASH_SLUG = "deepseek-v4-flash";
export const DEEPSEEK_41_FLASH_SLUG = "deepseek-v4-1-flash";
export const DEEPSEEK_41_FLASH_1017_SLUG = "deepseek-v4-1-flash-1017";
export const DEEPSEEK_41_FLASH_1214_SLUG = "deepseek-v4-1-flash-1214";
export const KIMI_K3_FAST_SLUG = "kimi-k3-fast";
export const KIMI_K31_PRO_SLUG = "kimi-k3-1-pro";
export const QWEN_4_35B_A3B_SLUG = "qwen4-35b-a3b";
export const QWEN_4_MAX_SLUG = "qwen-4-max";
export const QWEN_38_MAX_SLUG = "qwen-3-8-max";
export const QWEN_38_MAX_PRIME_SLUG = "qwen-3-8-max-prime";
export const QWEN_38_FLASH_SLUG = "qwen-3-8-flash";
export const QWEN_37_FLASH_SLUG = "qwen-3-7-flash";
export const MUSE_EMBER_11_SLUG = "meta-muse-ember-1-1";
export const MUSE_GLIMMER_15_SLUG = "meta-muse-glimmer-1-5";
export const MUSE_EMBER_SLUG = "meta-muse-ember";
export const MUSE_WONDER_10_SLUG = "meta-muse-wonder-1-0";
export const MUSE_SPARK_13_SLUG = "meta-muse-spark-1-3";
export const MISTRAL_5_FLASH_SLUG = "mistral-5-flash";
export const MISTRAL_5_NANO_SLUG = "mistral-5-nano";
export const MISTRAL_LARGE_4_SLUG = "mistral-large-4";
export const GLM_54_SLUG = "glm-5-4";
export const GLM_53_SLUG = "glm-5-3";
export const MINIMAX_M4_SLUG = "minimax-m4";
export const MINIMAX_M31_FLASH_SLUG = "minimax-m3-1-flash";
export const MIMO_V26_PRO_SLUG = "xiaomi-mimo-v2-6-pro";

// Image landings
export const NANO_BANANA_3_SLUG = "nano-banana-3";
export const NANO_BANANA_21_SLUG = "nano-banana-2-1";
export const NANO_BANANA_SLUG = "nano-banana";
export const NANO_BANANA_LITE_SLUG = "nano-banana-lite";
export const NANO_BANANA_PRO_SLUG = "nano-banana-pro";
export const MINIMAX_H3_IMAGE_SLUG = "minimax-h3-image";
export const GPT_IMAGE_26_FLARE_SLUG = "gpt-image-2-6-flare";
export const GPT_IMAGE_26_SUNBURST_SLUG = "gpt-image-2-6-sunburst";
export const GPT_IMAGE_25_FLARE_SLUG = "gpt-image-2-5-flare";
export const GPT_IMAGE_25_SUNBURST_SLUG = "gpt-image-2-5-sunburst";
export const GPT_IMAGE_SLUG = "gpt-image-2";
export const MUSE_IMAGE_20_SLUG = "meta-muse-image-2-0";
export const FLUX_31_IMAGE_SLUG = "flux-3-1-image";
export const FLUX_3_IMAGE_SLUG = "flux-3-image";
export const FLUX_3_IMAGE_KLEIN_SLUG = "flux-3-image-klein";
export const FLUX_SLUG = "flux-2-max";
export const RECRAFT_SLUG = "recraft-v4-1-pro";
export const RECRAFT_FLASH_V2_SLUG = "recraft-v4-1-flash-v2";
export const RECRAFT_FLASH_SLUG = "recraft-v4-1-flash";
export const GROK_IMAGINE_20_SLUG = "grok-imagine-2-0";
export const GROK_IMAGINE_SLUG = "grok-imagine";
export const SEEDREAM_55_SLUG = "seedream-5-5";
export const SEEDREAM_PRO_SLUG = "seedream-5-0-pro";
export const SEEDREAM_LITE_SLUG = "seedream-5-0-lite";
export const SEEDREAM_45_SLUG = "seedream-4-5";
export const MAI_IMAGE_27_SLUG = "mai-image-2-7";
export const MAI_IMAGE_27_FLASH_SLUG = "mai-image-2-7-flash";
export const MAI_IMAGE_26_SLUG = "mai-image-2-6";
export const MAI_IMAGE_26_FLASH_SLUG = "mai-image-2-6-flash";

// Video landings
export const VEO_SLUG = "veo-3-1";
export const GROK_IMAGINE_VIDEO_SLUG = "grok-imagine-video";
export const GROK_IMAGINE_VIDEO_LITE_SLUG = "grok-imagine-video-lite";
export const HAPPYWAN_SLUG = "happywan";
export const HAPPYWAN_PRIME_SLUG = "happywan-prime";
export const WAN_30_SLUG = "wan-3-0";
export const MUSE_VIDEO_20_SLUG = "meta-muse-video-2-0";
export const KLING_45_SLUG = "kling-4-5";
export const KLING_30_SLUG = "kling-3-0";
export const KLING_30_I2V_SLUG = "kling-3-0-image-to-video";
export const KLING_26_SLUG = "kling-2-6";
export const KLING_25_TURBO_SLUG = "kling-2-5-turbo";
export const FLUX_31_VIDEO_SLUG = "flux-3-1-video";
export const GEMINI_OMNI_12_FLASH_SLUG = "gemini-omni-1-2-flash";
export const FLUX_VIDEO_SLUG = "flux-3-video";
export const SEEDANCE_26_SLUG = "seedance-2-6";
export const SEEDANCE_26_FLASH_SLUG = "seedance-2-6-flash";
export const SEEDANCE_25_SLUG = "seedance-2-5";
export const SEEDANCE_25_FLASH_SLUG = "seedance-2-5-flash";
export const SEEDANCE_SLUG = "seedance-2-0";
export const SEEDANCE_FAST_SLUG = "seedance-2-0-fast";

/** Section sub-headings and composer hints, chosen by what the model produces. */
export const sectionCopy: Record<
  LandingKind,
  {
    benefitsSub: string;
    stepsSub: string;
    audienceSub: string;
    composerPlaceholder: (modelName: string) => string;
  }
> = {
  text: {
    benefitsSub:
      "Чем модель выделяется и за что её выбирают для работы с текстом",
    stepsSub: "Первый ответ — через минуту после регистрации",
    audienceSub:
      "Инструмент для всех, кто каждый день работает с текстом и документами",
    composerPlaceholder: (modelName) => `Спросите ${modelName} о чём угодно…`,
  },
  image: {
    benefitsSub:
      "Чем модель выделяется и за что её выбирают для генерации изображений",
    stepsSub: "Первое изображение — через минуту после регистрации",
    audienceSub:
      "Инструмент для всех, кому картинки нужны каждый день, а не раз в квартал",
    composerPlaceholder: () => "Опишите изображение на русском…",
  },
  video: {
    benefitsSub:
      "Чем модель выделяется и за что её выбирают для генерации видео",
    stepsSub: "Первый ролик — через несколько минут после регистрации",
    audienceSub:
      "Инструмент для всех, кому нужно видео без съёмочной группы и монтажа",
    composerPlaceholder: () => "Опишите сцену на русском…",
  },
};

const DEFAULT_ASK_STEP_TEXT =
  "Текстом на русском — или прикрепите документ, ссылку или код.";

export const buildSteps = (
  name: string,
  askStepText: string = DEFAULT_ASK_STEP_TEXT
): LandingStep[] => [
  {
    title: "Зарегистрируйтесь",
    text: `Аккаунт за 30 секунд — нужен только email. ${NEW_USER_BONUS_SHORT_RU}.`,
  },
  {
    title: `Выберите ${name}`,
    text: "Переключитесь на модель в списке — в один клик, как и на любую из 30+.",
  },
  {
    title: "Задайте вопрос",
    text: askStepText,
  },
  {
    title: "Получите ответ",
    text: "И продолжайте диалог в том же чате — модель помнит контекст разговора.",
  },
];

export const vpnFaq: LandingFaqItem = {
  question: "Нужен ли VPN или зарубежная карта?",
  answer:
    "Нет. GIPITI работает из России без VPN, оплата — российскими картами МИР, Visa или MasterCard.",
};

export const priceFaq: LandingFaqItem = {
  question: "Сколько это стоит?",
  answer: `Запросы оплачиваются с баланса. Подписка 999 ₽/мес включает 999 ₽ на баланс каждый месяц, а новым пользователям мы дарим ${NEW_USER_BONUS_UP_TO_RU}: ${NEW_USER_BONUS_BREAKDOWN_RU}. Этого хватит, чтобы попробовать.`,
};

export const documentsFaq: LandingFaqItem = {
  question: "Можно ли загружать документы?",
  answer:
    "Да. Прикрепите PDF, Word или таблицу — модель прочитает документ целиком, ответит на вопросы и сделает выжимку.",
};

export const sharedFaq: LandingFaqItem[] = [vpnFaq, priceFaq, documentsFaq];

export const vpnBenefit: LandingBenefit = {
  icon: "shield",
  title: "Без VPN и зарубежных карт",
  text: "Работает из России напрямую. Оплата картами МИР, Visa или MasterCard — в рублях.",
};

export const documentsBenefit: LandingBenefit = {
  icon: "file-text",
  title: "Понимает документы целиком",
  text: "Загрузите договор, отчёт или статью на десятки страниц — модель найдёт главное, ответит на вопросы и объяснит сложное простыми словами.",
};

export const writingBenefit: LandingBenefit = {
  icon: "pen",
  title: "Пишет как человек",
  text: "Посты, статьи, письма и описания товаров на живом русском языке — в нужном тоне и формате, без «нейросетевых» оборотов.",
};

export const lawyersAudience: LandingAudienceCard = {
  title: "Юристы и аналитики",
  text: "Анализ договоров, отчётов и таблиц: риски, выводы и краткое содержание — со ссылками на пункты.",
  userMessage:
    "Проверь договор аренды — какие пункты рискованные? 📄 dogovor.pdf",
  aiReply:
    "Нашёл **3 пункта**, на которые стоит обратить внимание. Самый важный — п. 4.2: арендодатель может…",
};

export const studentsAudience: LandingAudienceCard = {
  title: "Студенты и исследователи",
  text: "Конспекты, разбор сложных тем и работа с источниками — объяснения на вашем уровне.",
  userMessage: "Объясни трансформеры так, будто мне 15 лет",
  aiReply:
    "Представь очень внимательного читателя: он смотрит на **все слова сразу** и решает, какие важнее…",
};

export const analystsAudience: LandingAudienceCard = {
  title: "Аналитики и консультанты",
  text: "Выводы и рекомендации из отчётов, исследований и данных — как от сильного коллеги.",
  userMessage: "Сравни три коммерческих предложения и порекомендуй лучшее 📄",
  aiReply:
    "По совокупности критериев выигрывает **вариант Б** — на 12% дешевле при том же SLA…",
};

export const supportAudience: LandingAudienceCard = {
  title: "Поддержка и продажи",
  text: "Быстрые ответы клиентам в нужном тоне — вежливо, по делу и без шаблонности.",
  userMessage:
    "Ответь клиенту вежливо, но твёрдо: возврат по этому заказу невозможен",
  aiReply:
    "Здравствуйте! Спасибо, что написали. К сожалению, **по условиям заказа** возврат оформить нельзя, но мы можем предложить…",
};

/** Chips shared by the GPT landings — only models with a live landing. */
export const crossLandingChips: LandingModelChip[] = [
  { name: "Claude Opus 5.6", tag: "Текст", href: `/models/${OPUS_56_SLUG}` },
  { name: "Gemini 3.1 Pro", tag: "Текст", href: `/models/${GEMINI_PRO_SLUG}` },
  { name: "Grok 4.7", tag: "Текст", href: `/models/${GROK_47_SLUG}` },
];
