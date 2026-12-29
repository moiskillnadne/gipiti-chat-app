import { describe, expect, it } from "vitest";
import { isCrawler } from "@/server/experiments/is-crawler";

describe("isCrawler", () => {
  it.each([
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
    "Mozilla/5.0 (compatible; YandexPagechecker/1.0; +http://yandex.com/bots)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (compatible; Google-InspectionTool/1.0)",
    "Mail.RU_Bot/2.1",
    "WhatsApp/2.23",
    "TelegramBot (like TwitterBot)",
  ])("knows %s", (userAgent) => {
    expect(isCrawler(userAgent)).toBe(true);
  });

  it.each([
    "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 YaBrowser/24.1 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605.1.15 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/130 Mobile",
  ])("leaves a person alone: %s", (userAgent) => {
    expect(isCrawler(userAgent)).toBe(false);
  });
});
