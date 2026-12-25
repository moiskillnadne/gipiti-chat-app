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
    ["passport", "паспорт 45 10 № 123456"],
    ["passport", "паспорт серия 45 10 №123456"],
    ["passport", "серия 45 10 № 123456"],
    ["passport", "загранпаспорт 75 № 1234567"],
    ["card", "4276\u00ad 3800\u200b 1234   5679"],
    ["card", "карта 4276.3800.1234.5679"],
    ["card", "карта 42763800 12345679"],
    ["phone", "звоните +7.916.123.45.67"],
    ["phone", "тел 9161234567"],
    ["phone", "мой\u00a0телефон: 8\u200b916  123-45-67"],
    ["password", "PIN 4821"],
    ["password", "ПИН-код карты: 482100"],
    ["password", "CVV 123"],
    ["password", "cvc код 456"],
    ["password", "пароль зима2026"],
    ["password", "пароль: котик  \r\nи всё"],
    ["password", "pass: abc12345"],
    ["secret_key", "токен abcd1234efgh5678"],
    ["secret_key", "postgres://admin:s3cret@db.example.com:5432/app"],
    ["secret_key", "redis://:hunter2@localhost"],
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
    "Пароль хранится в виде SHA-256",
    "Пароль хэшируем через bcrypt12",
    "Пароль от базы хранить в DATABASE_URL_V2",
    "Иконки лежат в icon@2x.png и logo@1.5x.webp",
    "Номер дела 77 01 123456",
    "Заказ 1000000000 штук",
    "Макет тут: https://docs.example.com/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789",
  ])("lets «%s» through", (text) => {
    expect(findSensitiveData(text)).toBeNull();
  });
});
