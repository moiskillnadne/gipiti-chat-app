/**
 * Landing for the Meta image model: Muse Image 2.0.
 *
 * Facts the copy follows: generation and edits from one reference image, seven
 * aspect ratios with a fixed size each, one flat price per image.
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import { buildChips, buildImageSteps, sharedMediaFaq } from "./media-shared";
import {
  GPT_IMAGE_26_FLARE_SLUG,
  MUSE_IMAGE_20_SLUG,
  MUSE_VIDEO_20_SLUG,
  NANO_BANANA_3_SLUG,
  SEEDREAM_55_SLUG,
  vpnBenefit,
} from "./shared";
import type { ModelLanding } from "./types";

export const metaImageLandings: ModelLanding[] = [
  {
    kind: "image",
    slug: MUSE_IMAGE_20_SLUG,
    updatedAt: "2026-12-22",
    modelId: "muse-image-2.0",
    name: "Meta Muse Image 2.0",
    vendor: "Meta",
    accent: "blue",
    badge: "Meta · Новинка · Изображения",
    h1Top: "Meta Muse Image 2.0 —",
    h1Gradient: "картинки с русскими надписями",
    sub: `Модель Meta для изображений уже в GIPITI — рисует по описанию на русском, аккуратно выводит кириллицу и правит ваши фото, сохраняя предмет. Семь форматов кадра и невысокая цена за картинку. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Meta Muse Image 2.0",
    metaTitle: "Meta Muse Image 2.0 — картинки с русским текстом | GIPITI",
    metaDescription:
      "Meta Muse Image 2.0 в GIPITI — генерация и правка изображений по описанию: читаемые надписи на русском, семь форматов кадра, недорого. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Афиша летнего кинотеатра во дворе: крупная надпись «КИНО ПОД ЗВЁЗДАМИ», ниже «каждую пятницу в 21:00», ретро-иллюстрация, тёплые гирлянды, тёмно-синее небо, 3:4",
      aiIntro: "Готово — **афиша 3:4**, обе надписи на месте:",
      aspect: "3:4",
      resultCaption: "Летний кинотеатр · ретро-афиша с русским заголовком",
      resultMeta: "3:4 · 1344 × 1792",
      sample: {
        src: "/images/model-landings/meta-muse-image-2-0/cinema-poster.webp",
        alt: "Ретро-афиша с крупной надписью «КИНО ПОД ЗВЁЗДАМИ» и плашкой «каждую пятницу в 21:00»: зрители на пледах смотрят фильм во дворе под гирляндами и луной — изображение, созданное Meta Muse Image 2.0 в GIPITI",
        width: 960,
        height: 1280,
      },
    },
    benefits: [
      {
        icon: "pen",
        title: "Читаемые надписи на русском",
        text: "Заголовки и подписи, включая букву «Ё», получаются без искажений — удобно для афиш, открыток и обложек.",
      },
      {
        icon: "wand",
        title: "Меняет фон, а не товар",
        text: "Прикрепите фото и попросите сменить фон или добавить деталь: товар остаётся тем же.",
      },
      {
        icon: "ratio",
        title: "Семь форматов кадра",
        text: "1:1, 4:3, 3:4, 16:9, 9:16, 3:2 и 2:3 — выбираются перед генерацией.",
      },
      vpnBenefit,
    ],
    steps: buildImageSteps(
      "Meta Muse Image 2.0",
      "Опишите сцену, нужные надписи возьмите в кавычки — или прикрепите одно изображение и скажите, что изменить."
    ),
    audience: [
      {
        title: "Кафе и интерьеры",
        text: "Образы помещений для презентаций, меню и постов.",
        userMessage:
          "Интерьер небольшой кофейни в скандинавском стиле: светлое дерево, большие окна, утреннее солнце, растения, 16:9",
        aiReply: "**Интерьер 16:9** · светлая кофейня утром",
        sample: {
          src: "/images/model-landings/meta-muse-image-2-0/scandinavian-cafe.webp",
          alt: "Светлая кофейня в скандинавском стиле: деревянные столы и стулья, большое окно на зелёную улицу, стойка с кофемашиной и растения",
          width: 1280,
          height: 720,
        },
      },
      {
        title: "Авторы и издатели",
        text: "Иллюстрации для детских книг, открыток и статей.",
        userMessage:
          "Иллюстрация для детской книги: ёжик с фонариком идёт по осеннему лесу, акварель, 9:16",
        aiReply: "**Иллюстрация 9:16** · ёжик в осеннем лесу",
        sample: {
          src: "/images/model-landings/meta-muse-image-2-0/hedgehog-watercolor.webp",
          alt: "Акварельная иллюстрация: ёжик с рюкзачком и фонариком идёт по тропинке через осенний лес мимо грибов и домика в корнях дерева",
          width: 800,
          height: 1423,
        },
      },
      {
        title: "Интернет-магазины",
        text: "Новый антураж для товара без повторной съёмки.",
        userMessage:
          "Замени чёрный камень на белый мрамор и положи рядом веточку лаванды, сам флакон не меняй 📎 perfume.jpg",
        aiReply: "**Правка готова** · мрамор и лаванда, флакон прежний",
        sample: {
          src: "/images/model-landings/meta-muse-image-2-0/perfume-marble-edit.webp",
          alt: "Отредактированное предметное фото: стеклянный флакон духов с металлической крышкой в каплях воды на белом мраморе рядом с веточкой лаванды",
          width: 1024,
          height: 1024,
        },
      },
    ],
    faq: [
      {
        question: "Что такое Meta Muse Image 2.0?",
        answer:
          "Модель Meta для генерации и редактирования изображений. В GIPITI она доступна без VPN, принимает запросы на русском а запросы списываются с баланса, который можно пополнить российской картой.",
      },
      {
        question: "Умеет ли модель писать по-русски на картинке?",
        answer:
          "Да, афиша на этой странице сделана ею: обе надписи из запроса читаются, включая «Ё». Мелкие подписи внизу модель добавила сама, поэтому проверьте весь текст перед публикацией.",
      },
      {
        question: "Как отредактировать своё изображение?",
        answer:
          "Прикрепите одну картинку и опишите, что поменять и что оставить как есть. Формат выберите такой же, как у исходника: по умолчанию стоит квадрат 1:1, и горизонтальное фото станет квадратным.",
      },
      {
        question: "Какого размера получаются картинки?",
        answer:
          "Зависит от формата: квадрат — 1536 × 1536, 16:9 — 2048 × 1152, 3:4 — 1344 × 1792. Цена за картинку от формата не зависит.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Meta Muse Video 2.0", tag: "Видео", slug: MUSE_VIDEO_20_SLUG },
      { name: "Nano Banana 3", tag: "Изображения", slug: NANO_BANANA_3_SLUG },
      {
        name: "GPT Image 2.6 Flare",
        tag: "Изображения",
        slug: GPT_IMAGE_26_FLARE_SLUG,
      },
      { name: "Seedream 5.5", tag: "Изображения", slug: SEEDREAM_55_SLUG },
    ]),
  },
];
