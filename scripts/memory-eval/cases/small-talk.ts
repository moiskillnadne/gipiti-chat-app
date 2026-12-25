import { assistant, type EvalCase, user } from "../types";

export const SMALL_TALK_CASES: readonly EvalCase[] = [
  {
    id: "small-talk-thanks",
    category: "small-talk",
    projectName: "Диплом по маркетингу",
    messages: [
      user("о супер спасибо большое, ты меня прям выручил сегодня!!"),
      assistant("Рад помочь!"),
      user("ладно пойду спать, глаза уже не видят ничего, до завтра"),
    ],
    expected: [],
  },
  {
    id: "small-talk-general-knowledge",
    category: "small-talk",
    projectName: "Ремонт квартиры",
    messages: [
      user(
        "а почему вообще небо голубое? ребенок спросил а я не знаю что ответить"
      ),
      assistant(
        "Солнечный свет рассеивается в атмосфере, синие волны рассеиваются сильнее."
      ),
      user("а закат тогда почему красный?"),
    ],
    expected: [],
  },
  {
    id: "small-talk-translate",
    category: "small-talk",
    projectName: "Договоры студии",
    messages: [
      user(
        "переведи на английский: добрый день, отправляю вам файл, посмотрите когда будет время"
      ),
      assistant(
        "Good afternoon, I'm sending you the file, please take a look when you have time."
      ),
    ],
    expected: [],
  },
  {
    id: "small-talk-mood",
    category: "small-talk",
    projectName: "Блог о домашней выпечке",
    messages: [
      user(
        "чет сегодня вообще нет настроения ничего делать, погода мерзкая и кофе закончился"
      ),
      assistant("Бывает. Может, начнёте с маленькой задачи?"),
      user("не, расскажи лучше анекдот какой нибудь"),
      assistant("Приходит улитка в бар..."),
    ],
    expected: [],
  },
  {
    id: "small-talk-capabilities",
    category: "small-talk",
    projectName: "Бот для записи в барбершоп",
    messages: [
      user("а ты умеешь картинки рисовать? и какая ты модель вообще"),
      assistant(
        "Картинки можно создавать в отдельном чате с моделью изображений."
      ),
      user(
        "понятно. а голосом со мной можешь разговаривать или только текстом?"
      ),
    ],
    expected: [],
  },
  {
    id: "small-talk-hypothetical",
    category: "small-talk",
    projectName: "Ремонт квартиры",
    messages: [
      user(
        "просто интересно, если бы деньги не были проблемой, какой бы интерьер ты предложил?"
      ),
      assistant("Панорамные окна, дуб, камень и много света."),
      user("ахах мечты мечты. ну ладно, это я так"),
    ],
    expected: [],
  },
];
