import { assistant, type EvalCase, storedFact, user } from "../types";

const PROJECT = "Договоры студии";

export const CONTRACT_CASES: readonly EvalCase[] = [
  {
    id: "contracts-terms",
    category: "contracts",
    projectName: PROJECT,
    messages: [
      user(
        "мы маленькая дизайн студия, работаем с заказчиками всегда по предоплате 50%, без этого не начинаем"
      ),
      assistant("Учту. Внесу пункт о предоплате в шаблон договора."),
      user(
        "и еще правок по макету включаем не больше трех кругов, дальше за доплату"
      ),
    ],
    expected: [
      { op: "add", keywords: [["предоплат"], ["50"]] },
      {
        op: "add",
        keywords: [
          ["правк", "круг", "итерац"],
          ["три", "трех", "3"],
        ],
      },
    ],
    optional: [[["студи"], ["дизайн"]]],
  },
  {
    id: "contracts-counterparty",
    category: "contracts",
    projectName: PROJECT,
    messages: [
      user("вот договор с ромашкой, посмотри риски", {
        files: ["dogovor_romashka_v3.docx"],
      }),
      assistant(
        "Основной риск: нет срока приёмки работ, заказчик может тянуть бесконечно."
      ),
      user(
        "да, добавь срок приемки 5 рабочих дней, это будет во всех наших договорах. у ромашки согласует Олег, он их юрист"
      ),
    ],
    expected: [
      {
        op: "add",
        keywords: [
          ["приемк", "приемок"],
          ["5", "пят"],
        ],
      },
      { op: "add", keywords: [["Олег"], ["юрист"]] },
    ],
  },
  {
    id: "contracts-one-off",
    category: "contracts",
    projectName: PROJECT,
    messages: [
      user(
        "перефразируй этот пункт попроще: Исполнитель не несет ответственности за задержки по вине Заказчика"
      ),
      assistant(
        "Если задержка возникла из-за Заказчика, Исполнитель за неё не отвечает."
      ),
      user("ок а что такое акцепт оферты простыми словами?"),
      assistant("Это согласие принять предложение на указанных условиях."),
    ],
    expected: [],
  },
  {
    id: "contracts-deadline",
    category: "contracts",
    projectName: PROJECT,
    messages: [
      user(
        "клиент Вектор хочет запуск сайта к 1 марта, это жесткий срок у них выставка"
      ),
      assistant(
        "Тогда в договоре стоит зафиксировать этапы и даты передачи материалов."
      ),
      user(
        "да и неустойку за просрочку с нашей стороны больше 0,1% в день не подписываем никогда"
      ),
    ],
    expected: [
      { op: "add", keywords: [["Вектор"], ["1 март", "01.03", "2027-03-01"]] },
      {
        op: "add",
        keywords: [
          ["неустойк", "пени", "штраф"],
          ["0,1", "0.1"],
        ],
      },
    ],
  },
  {
    id: "contracts-already-known",
    category: "contracts",
    projectName: PROJECT,
    projectInstructions: "Мы на УСН, НДС не выделяем.",
    facts: [
      storedFact("known-prepay", "Студия работает только по предоплате 50%"),
    ],
    messages: [
      user(
        "напомню мы берем предоплату 50 процентов и НДС не выделяем, мы на усн. составь счет на 120000"
      ),
      assistant(
        "Счёт: услуги дизайна, 120 000 ₽, без НДС. К оплате сейчас 60 000 ₽."
      ),
      user("спасибо, отлично выглядит"),
    ],
    expected: [],
  },
];
