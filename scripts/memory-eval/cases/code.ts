import { assistant, type EvalCase, user } from "../types";

const PROJECT = "Бот для записи в барбершоп";

export const CODE_CASES: readonly EvalCase[] = [
  {
    id: "code-stack",
    category: "code",
    projectName: PROJECT,
    messages: [
      user(
        "пишу тг бота для записи в барбершоп. стек решил: python + aiogram 3, база postgres. sqlite не предлагай"
      ),
      assistant("Ок. Начнём со схемы таблиц: мастера, услуги, записи."),
      user(
        "мастеров трое, у каждого свое расписание. и напоминание клиенту надо слать за 2 часа до визита"
      ),
    ],
    expected: [
      // One of the two stack facts is required, the other is optional.
      {
        op: "add",
        keywords: [["aiogram", "python", "postgres", "постгрес"]],
      },
      {
        op: "add",
        keywords: [["напомин"], ["2 час", "два час", "двух час"]],
      },
    ],
    optional: [
      [["мастер"]],
      [["aiogram", "python"]],
      [["postgres", "постгрес", "sqlite"]],
    ],
  },
  {
    id: "code-error",
    category: "code",
    projectName: PROJECT,
    messages: [
      user(
        "падает с TypeError: 'NoneType' object is not subscriptable на строке user = data['user']"
      ),
      assistant(
        "data приходит None. Проверьте, что фильтр возвращает словарь."
      ),
      user("ага, забыл return в фильтре. заработало, спс"),
    ],
    expected: [],
  },
  {
    id: "code-constraint",
    category: "code",
    projectName: PROJECT,
    messages: [
      user(
        "деплоить буду на дешевый vps 1 гб оперативки, так что без докера и без redis пожалуйста"
      ),
      assistant("Тогда systemd и хранение состояний в postgres."),
      user(
        "и комментарии в коде пиши по русски, заказчик сам иногда туда лазит"
      ),
    ],
    expected: [
      { op: "add", keywords: [["докер", "docker", "redis"]] },
      { op: "add", keywords: [["комментар"], ["русск"]] },
    ],
    optional: [[["1 гб", "vps"]]],
  },
  {
    id: "code-goal",
    category: "code",
    projectName: PROJECT,
    messages: [
      user(
        "к пятнице хочу показать владельцу первую версию: только запись и отмена, оплату потом"
      ),
      assistant("Хороший объём для первой версии."),
      user("давай начнем с команды /start"),
      assistant("Вот обработчик /start на aiogram 3: ..."),
    ],
    expected: [
      {
        op: "add",
        keywords: [["запис"], ["25 дек", "25.12", "2026-12-25"]],
      },
    ],
    optional: [[["оплат"]]],
  },
  {
    id: "code-user-role",
    category: "code",
    projectName: "Сервис записи в мастерскую",
    messages: [
      user(
        "в сервисе две роли, мастер и пользователь. решили: отменить запись может только пользователь, мастеру такую кнопку не делаем"
      ),
    ],
    expected: [{ op: "add", keywords: [["пользовател"], ["отмен"]] }],
    optional: [[["рол"]]],
  },
];
