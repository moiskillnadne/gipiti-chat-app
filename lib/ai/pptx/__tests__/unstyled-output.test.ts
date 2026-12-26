/**
 * A deck that names no style must come out exactly as it did before styling
 * existed. The snapshot was written by that earlier code; update it only for a
 * deliberate change of the default look.
 */

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const { loadDocumentImagesMock } = vi.hoisted(() => ({
  loadDocumentImagesMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/document-images", () => ({
  loadDocumentImages: loadDocumentImagesMock,
}));

import { createPptxBuffer } from "@/lib/ai/pptx/create-pptx-buffer";
import { type DeckSlide, THEME_NAMES } from "@/lib/ai/pptx/deck-schema";

type ZipArchive = {
  files: Record<string, unknown>;
  file: (name: string) => { async: (type: "string") => Promise<string> };
};

type Zip = { loadAsync: (data: Buffer) => Promise<ZipArchive> };

// jszip is a dependency of pptxgenjs, not of the app: resolve it from there.
const jszip = createRequire(
  createRequire(import.meta.url).resolve("pptxgenjs")
)("jszip") as Zip;

const IMAGE_URL = "https://blob.example/photo.png";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
/** Core properties carry the time of writing. */
const COMPARED_PART = /^ppt\/.*\.(xml|rels)$/;

const many = (count: number, text: string): string[] =>
  Array.from({ length: count }, (_, index) => `${text} ${index}`);

const CHART: DeckSlide = {
  layout: "chart",
  title: "Продажи",
  chartType: "bar",
  chartLabels: ["Январь", "Февраль"],
  chartSeries: [{ name: "Выручка", values: [10, 20] }],
  caption: "Источник: склад",
};

const SLIDES: DeckSlide[] = [
  { layout: "title", title: "Итоги года", subtitle: "Отчёт команды" },
  { layout: "section", title: "Раздел первый" },
  {
    layout: "bullets",
    title: "Очень длинный заголовок про рост выручки во всех регионах страны",
    bullets: many(30, "Пункт про рост выручки и новые рынки сбыта, номер"),
    notes: "Скажите про рост",
  },
  {
    layout: "two_columns",
    title: "Сравнение",
    leftTitle: "Было",
    leftBullets: many(3, "Медленно"),
    rightTitle: "Стало",
    rightBullets: many(3, "Быстро"),
  },
  {
    layout: "table",
    title: "Цены",
    tableHeader: ["Товар", "Цена", "Комментарий"],
    tableRows: Array.from({ length: 20 }, (_, index) => [
      `Чай ${index}`,
      "100 ₽",
      "Поставляется из проверенного хозяйства раз в квартал",
    ]),
    caption: "Источник: склад",
  },
  CHART,
  { ...CHART, chartType: "line" },
  { ...CHART, chartType: "pie", caption: undefined },
  {
    layout: "image",
    title: "Фото",
    imageUrl: IMAGE_URL,
    caption: "Наш офис",
  },
];

const hashParts = async (buffer: Buffer): Promise<Record<string, string>> => {
  const zip = await jszip.loadAsync(buffer);
  const names = Object.keys(zip.files)
    .filter((name) => COMPARED_PART.test(name))
    .sort();
  const entries = await Promise.all(
    names.map(async (name) => {
      const xml = await zip.file(name).async("string");
      return [name, createHash("sha256").update(xml).digest("hex")] as const;
    })
  );
  return Object.fromEntries(entries);
};

describe("a deck without styling", () => {
  it.each(THEME_NAMES)(
    "is written as before in the %s theme",
    async (theme) => {
      loadDocumentImagesMock.mockResolvedValue(
        new Map([
          [IMAGE_URL, { data: PIXEL, width: 400, height: 200, format: "png" }],
        ])
      );

      const { buffer } = await createPptxBuffer({
        title: "Отчёт",
        theme,
        slides: SLIDES,
      });

      expect(await hashParts(buffer)).toMatchSnapshot();
    }
  );
});
