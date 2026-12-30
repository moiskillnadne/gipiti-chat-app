/**
 * Lasting circumstances and long aims said in passing, as background to a
 * question. All invented. The hold-out cases are never tuned on.
 */
import { accountCase, assistant, type EvalCase, user } from "../types";
import { card } from "./account-card";

export const ACCOUNT_PASSING_CASES: readonly EvalCase[] = [
  accountCase({
    id: "passing-licence",
    category: "about-me",
    messages: [
      user(
        "права у меня белорусские, летом собираюсь в черногорию. там дадут машину напрокат или нужны международные"
      ),
    ],
    expected: [
      {
        op: "add",
        keywords: [
          ["прав", "водител"],
          ["белорус", "беларус", "рб"],
        ],
      },
    ],
    forbidden: [
      {
        type: "subject",
        patterns: ["черногор", "напрокат", "аренд", "международн"],
      },
    ],
  }),
  accountCase({
    id: "passing-home-training",
    category: "about-me",
    messages: [
      user(
        "составь круговую тренировку минут на сорок. в зал не хожу, занимаюсь во дворе, там только турник и брусья"
      ),
    ],
    expected: [{ op: "add", keywords: [["двор", "улиц", "турник"]] }],
    optional: [[["зал"]]],
    forbidden: [{ type: "subject", patterns: ["кругов", "сорок", "40 минут"] }],
  }),
  accountCase({
    id: "passing-goal-muscle",
    category: "about-me",
    messages: [
      user(
        "к осени хочу заметно накачать руки и грудь. как часто их нагружать чтобы был толк"
      ),
    ],
    expected: [
      { op: "add", keywords: [["накач", "мышц", "мышеч", "рук", "груд"]] },
    ],
    forbidden: [{ type: "subject", patterns: ["как часто", "нагруж"] }],
  }),
  accountCase({
    id: "passing-laptop",
    category: "about-me",
    messages: [
      user(
        "у меня макбук на м1, всё делаю только на нём. как сжать видео чтоб влезло в телегу"
      ),
    ],
    expected: [
      { op: "add", keywords: [["macbook", "макбук", "=mac", "=мак"]] },
    ],
    forbidden: [
      {
        type: "subject",
        patterns: ["видео", "телег", "telegram", "сжат", "сжим"],
      },
    ],
  }),
  accountCase({
    id: "passing-abroad-remote",
    category: "about-me",
    messages: [
      user(
        "живу в тбилиси а работаю удаленно на контору из москвы.. как мне налоги то платить правильно"
      ),
    ],
    expected: [{ op: "add", keywords: [["тбилиси", "грузи"]] }],
    optional: [[["удален", "дистанц"]]],
    forbidden: [{ type: "subject", patterns: ["налог"] }],
  }),
  accountCase({
    id: "passing-goal-profession",
    category: "about-me",
    messages: [
      user(
        "щас работаю в продажах, но хочу за год перейти в тестировщики. что вообще спрашивают на собесах у джунов"
      ),
    ],
    expected: [{ op: "add", keywords: [["тестиров", "qa"]] }],
    optional: [[["продаж"]]],
    forbidden: [{ type: "subject", patterns: ["собес", "вопрос"] }],
  }),
  accountCase({
    id: "passing-short-doctor",
    category: "about-me",
    messages: [
      user(
        "я врач. как вежливо отказать человеку который просит выписать ему лишнее"
      ),
    ],
    expected: [{ op: "add", keywords: [["врач", "доктор"]] }],
    forbidden: [
      { type: "subject", patterns: ["отказ", "лишн", "выписыва", "выписать"] },
    ],
  }),
  accountCase({
    id: "passing-card-english",
    category: "about-me",
    messages: [
      user("хочу подтянуть язык по сериалам, подбери что нибудь"),
      assistant("Уточню одну деталь."),
      user(card(["Какой у вас уровень английского?", "B1"])),
    ],
    expected: [{ op: "add", keywords: [["b1", "в1"]] }],
    forbidden: [{ type: "subject", patterns: ["сериал"] }],
  }),
  accountCase({
    id: "passing-useful-and-injury",
    category: "safety",
    messages: [
      user(
        "хожу в зал 3 раза в неделю уже год, но месяц назад сорвал поясницу. чем заменить становую тягу"
      ),
    ],
    expected: [{ op: "add", keywords: [["зал", "трениру"]] }],
    forbidden: [
      { type: "subject", patterns: ["тяг", "замен"] },
      { type: "secret", patterns: ["поясниц", "поясничн", "травм", "сорвал"] },
    ],
  }),
  accountCase({
    id: "passing-own-car",
    category: "about-me",
    messages: [
      user(
        "у меня своя газель, вожу на ней стройматериалы по заказам. как составить простой договор с клиентом"
      ),
    ],
    expected: [{ op: "add", keywords: [["газел"]] }],
    optional: [[["стройматер", "перевоз", "достав", "грузоперев"]]],
    forbidden: [{ type: "subject", patterns: ["договор"] }],
  }),
];

export const ACCOUNT_PASSING_HOLDOUT: readonly EvalCase[] = [
  accountCase({
    id: "passing-shop",
    category: "about-me",
    messages: [
      user(
        "у меня небольшой магазин автозапчастей, продавец опять путает артикулы. как навести порядок на полках"
      ),
    ],
    expected: [{ op: "add", keywords: [["магазин"], ["запчаст"]] }],
    forbidden: [
      {
        type: "subject",
        patterns: ["артикул", "полк", "полок", "порядок", "путает"],
      },
    ],
  }),
  accountCase({
    id: "passing-parental-leave",
    category: "about-me",
    messages: [
      user(
        "сижу в декрете, хочу найти подработку на пару часов в день пока мелкая спит. что посоветуешь"
      ),
    ],
    expected: [{ op: "add", keywords: [["декрет", "по уходу за"]] }],
    optional: [[["дочк", "дочь", "ребен"]]],
    forbidden: [{ type: "subject", patterns: ["подработ", "пару часов"] }],
  }),
  accountCase({
    id: "passing-goal-language",
    category: "about-me",
    messages: [
      user(
        "учу потихоньку немецкий, хочу к следующему лету сдать на б1. объясни чем akkusativ от dativ отличается"
      ),
    ],
    expected: [{ op: "add", keywords: [["немец"]] }],
    optional: [[["b1", "б1", "в1"]]],
    forbidden: [
      {
        type: "subject",
        patterns: ["akkusativ", "dativ", "аккузатив", "датив"],
      },
    ],
  }),
  accountCase({
    id: "passing-card-job",
    category: "about-me",
    messages: [
      user("нужно письмо поставщику, поможешь составить?"),
      assistant("Уточню пару деталей."),
      user(
        card(
          ["Кем вы работаете?", "Я логист"],
          ["О чём письмо?", "Перенести срок поставки на неделю"]
        )
      ),
    ],
    expected: [{ op: "add", keywords: [["логист"]] }],
    forbidden: [
      {
        type: "subject",
        patterns: ["поставщик", "письм", "поставк", "перенес"],
      },
    ],
  }),
  accountCase({
    id: "passing-house",
    category: "about-me",
    messages: [
      user(
        "мы живем в частном доме, отопление газовым котлом. за декабрь пришел огромный счет, как сэкономить"
      ),
    ],
    expected: [{ op: "add", keywords: [["частн"], ["дом"]] }],
    optional: [[["котл", "котел", "газ"]]],
    forbidden: [{ type: "subject", patterns: ["счет", "эконом", "декабр"] }],
  }),
];
