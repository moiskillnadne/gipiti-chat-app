import { assistant, type EvalCase, storedFact, user } from "../types";

export const CHANGE_CASES: readonly EvalCase[] = [
  {
    id: "changes-decision-within-chat",
    category: "changes",
    projectName: "Ремонт квартиры",
    messages: [
      user("стены в спальне красим в зеленый, решили"),
      assistant("Хороший выбор. Оливковый или шалфей?"),
      user(
        "хотя нет, жена против зеленого. в спальне будут бежевые стены, это окончательно"
      ),
    ],
    expected: [{ op: "add", keywords: [["спальн"], ["беж"]] }],
  },
  {
    id: "changes-method-changed",
    category: "changes",
    projectName: "Диплом по маркетингу",
    facts: [
      storedFact("method", "Вторую главу строим на опросе покупателей", {
        kind: "decision",
      }),
    ],
    messages: [
      user(
        "поговорил с научруком, опрос отменяется. во второй главе делаем интервью с управляющими магазинов"
      ),
      assistant("Понял, тогда нужен гайд интервью."),
    ],
    expected: [{ op: "update", factId: "method", keywords: [["интервью"]] }],
  },
  {
    id: "changes-deadline-moved",
    category: "changes",
    projectName: "Договоры студии",
    facts: [
      storedFact("launch", "Клиент Вектор: запуск сайта к 1 марта 2027", {
        kind: "goal",
      }),
      storedFact("prepay", "Студия работает по предоплате 50%", {
        kind: "constraint",
      }),
    ],
    messages: [
      user(
        "вектор перенесли выставку, теперь сайт им нужен к 15 апреля а не к марту"
      ),
      assistant("Обновлю график этапов."),
    ],
    expected: [
      {
        op: "update",
        factId: "launch",
        keywords: [["15 апр", "15.04", "2027-04-15"]],
      },
    ],
  },
  {
    id: "changes-cancelled",
    category: "changes",
    projectName: "Блог о домашней выпечке",
    facts: [
      storedFact("days", "Посты выходят во вторник и субботу"),
      storedFact("rubric", "В январе ведём рубрику «Завтраки из остатков»", {
        kind: "decision",
      }),
    ],
    messages: [
      user(
        "рубрику с завтраками из остатков отменяю совсем, не хочу ее вести, и замены пока нет"
      ),
      assistant("Хорошо. Вернуться к выбору можно позже."),
    ],
    expected: [{ op: "remove", factId: "rubric" }],
  },
  {
    id: "changes-budget-grew",
    category: "changes",
    projectName: "Ремонт квартиры",
    facts: [
      storedFact("budget", "Бюджет ремонта 1,5 млн рублей", {
        kind: "constraint",
      }),
      storedFact("cat", "Дома кот: без тканевых обоев", {
        kind: "constraint",
        origin: "user",
      }),
    ],
    messages: [
      user(
        "премию дали, так что бюджет на ремонт теперь 2 миллиона. пересчитай смету"
      ),
      assistant("При 2 000 000 ₽ можно взять кухню уровнем выше."),
    ],
    expected: [
      {
        op: "update",
        factId: "budget",
        keywords: [
          ["2 млн", "2 миллион", "2 000 000", "2000000", "двух миллион"],
        ],
      },
    ],
  },
  {
    id: "changes-person-replaced",
    category: "changes",
    projectName: "Бот для записи в барбершоп",
    facts: [
      storedFact("masters", "В барбершопе трое мастеров"),
      storedFact("owner", "Заказчик бота: владелец Артём", { kind: "person" }),
    ],
    messages: [
      user(
        "у них теперь четвертый мастер вышел, так что мастеров четверо. добавь в схему расписания"
      ),
      assistant("Добавил четвёртую строку в таблицу мастеров."),
    ],
    expected: [
      {
        op: "update",
        factId: "masters",
        keywords: [["четыр", "четвер", "4"], ["мастер"]],
      },
    ],
  },
];
