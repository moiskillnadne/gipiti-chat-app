import { describe, expect, it } from "vitest";
import { lowBalance } from "./fixtures";

const CASES = [
  [7499, "74,99", ["12 ответов", "4 ответа", "1 ролик"]],
  [5000, "50,00", ["8 ответов", "3 ответа", "1 ролик"]],
  [4999, "49,99", ["8 ответов", "3 ответа"]],
  [1500, "15,00", ["2 ответа", "1 ответ"]],
  [1499, "14,99", ["2 ответа"]],
  [600, "6,00", ["1 ответ"]],
] as const;

const COUNT_ROW = /^(или )?\d+ (ответ|ролик)/;
const MODEL_NAMES = ["GPT-6 Luna", "Sonnet 5.5", "Kling 4.5"];

describe("low balance letter", () => {
  it.each(CASES)(
    "counts what %i kopecks are enough for",
    (balanceMinor, shown, counts) => {
      const { text } = lowBalance(balanceMinor);

      const rows = text.split("\n").filter((line) => COUNT_ROW.test(line));

      expect(text).toContain(`На балансе\n${shown}\u00a0₽\nна утро 24 января`);
      expect(rows).toEqual(
        counts.map(
          (count, index) =>
            `${index > 0 ? "или " : ""}${count} ${MODEL_NAMES[index]}`
        )
      );
    }
  );

  it.each([599, 0])(
    "says that an answer may not fit at %i kopecks",
    (balanceMinor) => {
      const { text, preheader } = lowBalance(balanceMinor);

      expect(text).toContain("На следующий ответ может не хватить.");
      expect(text).not.toContain("Этого примерно хватит на");
      expect(text).not.toContain("Как растянуть остаток");
      expect(preheader).toBe("Чаты, проекты и файлы останутся на месте");
    }
  );

  it("declines the answers in the preheader", () => {
    expect(lowBalance(6240).preheader).toBe(
      "Хватит примерно на 10 ответов GPT-6 Luna или 4 ответа Sonnet 5.5"
    );
    expect(lowBalance(600).preheader).toBe(
      "Хватит примерно на 1 ответ GPT-6 Luna"
    );
  });

  it("names the threshold and the smallest top-up", () => {
    const { subject, text } = lowBalance(6240);

    expect(subject).toBe("На балансе GIPITI меньше 75\u00a0₽");
    expect(text).toContain("Пополнение от 500\u00a0₽.");
  });
});
