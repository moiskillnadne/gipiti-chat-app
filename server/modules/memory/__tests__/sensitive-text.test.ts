import { describe, expect, it } from "vitest";

import { findSensitiveData } from "@/server/modules/memory/sensitive-text";

describe("findSensitiveData", () => {
  it.each([
    ["card", "Карта 4276 3800 1234 5679 для оплаты"],
    ["card", "номер 2200000000000004"],
    ["phone", "Мой телефон +7 (916) 123-45-67"],
    ["phone", "звонить 89161234567"],
    ["phone", "прораб: 916 123 45 67"],
    ["phone", "офис (495) 123-45-67"],
    ["phone", "London office +44 20 7946 0958"],
    ["passport", "паспорт 45 10 123456"],
    ["passport", "Паспорт: серия 4510 номер 123456"],
    ["passport", "загранпаспорт 75 1234567"],
    ["snils", "СНИЛС 112-233-445 95"],
    ["inn", "мой ИНН 500100732259"],
    ["inn", "ИНН заказчика 7707083893"],
    ["secret_key", "ключ sk-proj-abcdefghij1234567890"],
    ["secret_key", "ghp_abcdefghijklmnopqrstuvwxyz0123456789"],
    ["secret_key", "токен: a8f3k2m9q1w7e5r4"],
    ["secret_key", "в конфиге Zx9kLmQ2vB7nRtY4wPaS8dFgH1jKoE3u"],
    ["secret_key", "Bearer abcdefghij.klmnopqrst-uvwxyz"],
    ["email", "пишите на ivan.petrov@example.ru"],
    ["email", "почта анна@почта.рф"],
    ["password", "пароль: qwerty"],
    ["password", "Пароль от роутера = 12345678"],
    ["password", "пароль: котик"],
    ["password", "пароль от wifi Qwerty123"],
  ])("finds %s in «%s»", (kind, text) => {
    expect(findSensitiveData(text)).toBe(kind);
  });

  it.each([
    "Оформляем список литературы по ГОСТ Р 7.0.5-2008",
    "ГОСТ 7.32-2017, источники не старше 2021 года",
    "Черновик сдать до 20.01.2027, защита 15 июня 2027",
    "Сравниваем 2023 2024 2025 2026 годы",
    "Бюджет ремонта 1 500 000 ₽, из них 350000 на кухню",
    "Выручка выросла с 8 950 000 000 до 9 100 000 000 рублей",
    "Договор № 45/2026-АР от 12 декабря",
    "Файл Договор_аренды_v3_final.docx",
    "Версия Next.js 16.4.6, порт 5432",
    "Пароли в коде не храним, только в переменных окружения",
    "Пароль меняется раз в месяц",
    "Заказ 1000000000 штук",
    "Макет тут: https://docs.example.com/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789",
  ])("lets «%s» through", (text) => {
    expect(findSensitiveData(text)).toBeNull();
  });
});
