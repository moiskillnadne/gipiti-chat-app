/**
 * The search over a mixed set of chats, as a person has them: targets among
 * many chats that share their words. A change of matching or ranking must keep
 * the right chat among those returned, and first in nearly every query.
 */
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat, message } from "@/server/db/schema";
import {
  deleteUsers,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { searchPastChats } from "@/server/modules/chat-search/search-past-chats";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const userIds: string[] = [];

/** A new user with one chat per text, in one message of theirs. */
const seedChats = async (
  texts: readonly string[]
): Promise<{ owner: string; ids: string[] }> => {
  const userId = await seedUser();
  userIds.push(userId);
  const chats = texts.map((_said, index) => ({
    id: randomUUID(),
    userId,
    title: "Новый чат",
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
  }));
  await db.insert(chat).values(chats);
  await db.insert(message).values(
    chats.map(({ id, createdAt }, index) => ({
      id: randomUUID(),
      chatId: id,
      role: "user",
      parts: [{ type: "text", text: texts[index] }],
      attachments: [],
      createdAt,
    }))
  );

  return { owner: userId, ids: chats.map(({ id }) => id) };
};

const search = async (userId: string, query: string): Promise<string[]> =>
  (
    await searchPastChats(
      { userId, projectId: null, currentChatId: randomUUID() },
      query
    )
  ).map(({ id }) => id);

const repeat = (count: number, text: string): string[] =>
  Array.from({ length: count }, (_item, index) => `${text}, вариант ${index}`);

/** What the person asks, and the chat they mean. */
const CASES: [query: string, said: string][] = [
  [
    "помнишь договор аренды и залог",
    "помоги с договором аренды, хозяин просит залог за два месяца",
  ],
  ["бюджет свадьбы", "посчитай бюджет свадьбы на 60 гостей"],
  ["смета на кухню", "смета на ремонт кухни: шкафы и столешница"],
  [
    "найди чат, где я выбирал ноутбук",
    "какой ноутбук взять для учёбы, сравни MacBook и Lenovo",
  ],
  ["номер заказа INV-88421", "счёт INV-88421 оплачен, когда придёт товар"],
  ["как мы называли котов", "придумай имена котам, у нас их двое"],
  ["идеи подарка", "есть идея подарка маме на юбилей"],
  ["обсуждали список покупок", "составь список покупок на неделю"],
  ["была ошибка на сервере", "разбираю ошибки деплоя на сервере"],
  ["ссылки на презентацию", "ссылка на презентацию не открывается"],
  ["помнишь звонок клиенту", "нужен скрипт звонка клиенту"],
  ["кредита на машину", "рассчитай кредит на машину под 18 процентов"],
  ["диплома по маркетингу", "план диплома по маркетингу"],
  ["оценок за семестр", "оценка за семестр и средний балл"],
  ["бизнес-плана кофейни", "напиши бизнес план кофейни"],
  ["интернет-магазина свечей", "описания товаров: интернет магазин свечей"],
  [
    "в прошлый раз про налоги",
    "как подать на налоговый вычет, какие налоги вернут",
  ],
  ["поездка в Грузию", "маршрут по Грузии на 7 дней, Тбилиси и Казбеги"],
  ["шарлотка", "рецепт шарлотки с яблоками"],
  ["тренировки для бега", "план тренировок для бега на 10 километров"],
  ["разговор про ИИ", "стратегия развития ИИ в компании"],
  ["отчет по продажам", "запрос SQL для отчёта по продажам"],
  ["указатели в c++", "учу C++ по вечерам, что такое указатели"],
  ["решали задачу про поезда", "реши задачу: два поезда идут навстречу"],
  ["идея приложения", "обсудим идеи приложения для собачников"],
];

const OTHERS = [
  ...repeat(20, "сколько заложить в бюджет на ремонт ванной"),
  "вчера обсуждали погоду",
  ...repeat(8, "погода в марте 2026"),
  ...repeat(8, "рецепт пирога, 500 граммов муки"),
  ...repeat(8, "проверь договор подряда"),
  ...repeat(8, "составь план на неделю"),
  ...repeat(5, "идёт дождь, чем заняться"),
  ...repeat(5, "который час в Токио"),
  ...repeat(8, "когда оплата заказа и какой номер"),
  ...repeat(10, "помоги с письмом начальнику"),
  ...repeat(10, "о чём мы говорили в прошлый раз"),
  ...repeat(10, "переведи на английский короткое приветствие"),
  ...repeat(10, "какие фильмы посмотреть вечером"),
  ...repeat(10, "как ухаживать за фикусом дома"),
  ...repeat(14, "объясни простыми словами, что такое инфляция"),
];

describe("the search over a mixed set of chats", () => {
  let userId = "";
  let ids: string[] = [];

  beforeAll(async () => {
    ({ owner: userId, ids } = await seedChats([
      ...CASES.map(([, said]) => said),
      ...OTHERS,
    ]));
  });

  afterAll(async () => {
    await deleteUsers(userIds);
    await closeDatabaseConnection();
  });

  it("returns the chat meant by every query, first in nearly all", async () => {
    const places: [string, number][] = [];
    for (const [index, [query]] of CASES.entries()) {
      const found = await search(userId, query);
      places.push([query, found.indexOf(ids[index]) + 1]);
    }

    expect(ids.length).toBeGreaterThanOrEqual(150);
    expect(places.filter(([, place]) => place === 0)).toEqual([]);
    expect(places.filter(([, place]) => place > 1).length).toBeLessThanOrEqual(
      2
    );
  }, 60_000);

  const budget = {
    query: "обсуждали бюджет",
    topic: "бюджет на ремонт",
    filler: "вчера обсуждали погоду",
  };

  it.each([
    { ...budget, count: 20, total: 150 },
    { ...budget, count: 30, total: 150 },
    { ...budget, count: 15, total: 60 },
    {
      query: "прошлый разговор про налоги",
      topic: "как платить налоги",
      filler: "прошлый разговор о кино",
      count: 20,
      total: 150,
    },
  ])(
    "puts $count topic chats of $total first for $query",
    async ({ count, total, query, topic, filler }) => {
      const seeded = await seedChats([
        ...repeat(count, topic),
        filler,
        ...repeat(total - count - 1, "как ухаживать за фикусом"),
      ]);

      const found = await search(seeded.owner, query);

      expect(found).toHaveLength(8);
      const topicIds = new Set(seeded.ids.slice(0, count));
      expect(found.filter((id) => !topicIds.has(id))).toEqual([]);
    }
  );

  it.each([
    ["деньги", "весь день"],
    ["страна", "страх и страница"],
    ["проект", "проезд закрыт"],
    ["погода", "поговорим позже"],
    ["план", "планета земля"],
    ["котов", "который час"],
    ["идея", "поезд идёт"],
    ["работа", "рабочий стол"],
    ["машина", "машинист"],
  ])(
    "does not take for %j a word that only begins alike",
    async (query, said) => {
      const { owner } = await seedChats([said, "совсем другое"]);

      expect(await search(owner, query)).toEqual([]);
    }
  );

  it.each([
    "вчера обсуждали бюджет на ремонт",
    "покажи пожалуйста, что мы недавно решили насчёт бюджета на ремонт",
  ])("puts the topic first for %j", async (query) => {
    const { owner, ids: seeded } = await seedChats([
      ...repeat(20, "бюджет на ремонт"),
      "вчера обсуждали погоду, покажи пожалуйста",
      "недавно решили насчёт отпуска",
      ...repeat(40, "как ухаживать за фикусом"),
    ]);

    const found = await search(owner, query);

    const topicIds = new Set(seeded.slice(0, 20));
    expect(found.filter((id) => !topicIds.has(id))).toEqual([]);
  });

  it("weighs the words of a topic above «делали»", async () => {
    const { owner, ids: seeded } = await seedChats([
      ...repeat(20, "сайт для кафе"),
      "что вы делали на выходных",
      ...repeat(40, "как ухаживать за фикусом"),
    ]);

    const found = await search(owner, "делали сайт для кафе");

    expect(seeded.slice(0, 20)).toContain(found[0]);
  });

  it.each([
    ["список", "списка"],
    ["ошибка", "ошибок"],
    ["ссылка", "ссылок"],
    ["звонок", "звонка"],
    ["кредит", "кредита"],
    ["диплом", "диплома"],
    ["оценка", "оценок"],
    ["идея", "идеи"],
    ["идея", "идей"],
    ["идея", "идею"],
    ["идея", "идее"],
    ["идея", "идеей"],
    ["идея", "идеями"],
    ["идея", "идеях"],
    ["музей", "музея"],
    ["ресторан", "ресторане"],
    ["рестораны", "ресторан"],
    ["налоги", "налогов"],
    ["бизнес-план", "бизнес план"],
    ["интернет-магазин", "интернет магазине"],
  ])("finds the forms of %j and %j, both ways", async (first, second) => {
    for (const [query, said] of [
      [first, second],
      [second, first],
    ]) {
      const { owner, ids: seeded } = await seedChats([
        `тут ${said} есть`,
        "совсем другое",
      ]);

      expect(await search(owner, query)).toEqual([seeded[0]]);
    }
  });
});
