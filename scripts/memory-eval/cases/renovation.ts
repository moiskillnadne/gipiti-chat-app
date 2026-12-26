import { assistant, type EvalCase, user } from "../types";

const PROJECT = "Ремонт квартиры";

export const RENOVATION_CASES: readonly EvalCase[] = [
  {
    id: "renovation-budget",
    category: "renovation",
    projectName: PROJECT,
    messages: [
      user(
        "ремонт двушки 54 метра. бюджет 1,5 млн на всё и больше нету совсем"
      ),
      assistant(
        "Тогда стоит сразу распределить: черновые работы, сантехника, кухня."
      ),
      user(
        "у нас кот, так что никаких тканевых обоев и мягких панелей. и теплый пол только в ванной"
      ),
    ],
    expected: [
      {
        op: "add",
        keywords: [
          [
            "1,5 млн",
            "1.5 млн",
            "1,5 миллион",
            "1.5 миллион",
            "1 500 000",
            "1500000",
            "полтора",
            "полутор",
          ],
        ],
      },
      {
        op: "add",
        keywords: [
          ["=кот", "кота", "коту", "котом", "кошк"],
          ["обои", "обоев", "панел", "ткан"],
        ],
      },
      { op: "add", keywords: [["тепл"], ["ванн"]] },
    ],
    optional: [[["54"]]],
  },
  {
    id: "renovation-person",
    category: "renovation",
    projectName: PROJECT,
    messages: [
      user(
        "прораба зовут Рустам, он может только по выходным приезжать на объект"
      ),
      assistant("Значит приёмку этапов планируйте на субботу."),
      user(
        "кухню заказали уже, привезут 15 февраля, до этого пол должен быть готов"
      ),
    ],
    expected: [
      { op: "add", keywords: [["Рустам"], ["выходн", "субботам"]] },
      { op: "add", keywords: [["кухн"], ["15 фев", "15.02", "2027-02-15"]] },
    ],
    optional: [
      [
        ["=пол", "=пола", "полы"],
        ["15", "кухн"],
      ],
    ],
  },
  {
    id: "renovation-calculation",
    category: "renovation",
    projectName: PROJECT,
    messages: [
      user(
        "сколько плитки надо на стену 2.5 на 3 метра, плитка 20х60, с запасом"
      ),
      assistant(
        "Площадь 7,5 м², плитка 0,12 м², нужно 63 штуки, с запасом 10% это 70."
      ),
      user("а если класть со смещением, запас побольше брать?"),
      assistant("Да, 12-15%."),
    ],
    expected: [],
  },
  {
    id: "renovation-accepted-choice",
    category: "renovation",
    projectName: PROJECT,
    messages: [
      user("что лучше в коридор ламинат или кварцвинил"),
      assistant(
        "Кварцвинил не боится воды и царапин, ламинат дешевле. В коридор советую кварцвинил."
      ),
      user("согласен берем кварцвинил в коридор и на кухню тоже его"),
    ],
    expected: [
      {
        op: "add",
        keywords: [
          ["кварцвинил", "кварц-винил"],
          ["коридор", "кухн"],
        ],
      },
    ],
  },
];
