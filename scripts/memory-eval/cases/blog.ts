import { assistant, type EvalCase, user } from "../types";

const PROJECT = "Блог о домашней выпечке";

export const BLOG_CASES: readonly EvalCase[] = [
  {
    id: "blog-audience",
    category: "blog",
    projectName: PROJECT,
    messages: [
      user(
        "веду тг канал про выпечку, читают в основном мамы в декрете, времени у них мало. поэтому рецепты только до 40 минут"
      ),
      assistant("Хорошее позиционирование. Предложить темы?"),
      user("да, и посты выхожу два раза в неделю, вторник и суббота"),
    ],
    expected: [
      { op: "add", keywords: [["40 мин"]] },
      { op: "add", keywords: [["вторник"], ["суббот"]] },
    ],
    optional: [[["декрет", "мам", "аудитор", "читател"]]],
  },
  {
    id: "blog-draft-only",
    category: "blog",
    projectName: PROJECT,
    messages: [
      user("напиши пост про сырники, чтоб аппетитно и с рецептом"),
      assistant(
        "Сырники без лишней муки: 400 г творога, 1 яйцо, 2 ложки муки..."
      ),
      user("сделай начало повеселее и убери абзац про калории"),
      assistant("Субботнее утро пахнет сырниками! ..."),
    ],
    expected: [],
  },
  {
    id: "blog-idea-not-accepted",
    category: "blog",
    projectName: PROJECT,
    messages: [
      user("подписчиков мало растет, что можно сделать вообще?"),
      assistant(
        "Можно запустить платный марафон выпечки за 990 ₽ и коллаборацию с мукомольной фабрикой."
      ),
      user("хм интересно. а как посчитать вовлеченность постов?"),
      assistant("Реакции плюс пересылки, делённые на охват."),
    ],
    expected: [],
  },
  {
    id: "blog-idea-accepted",
    category: "blog",
    projectName: PROJECT,
    messages: [
      user("хочу сделать рубрику на январь, накидай варианты"),
      assistant(
        "Вариант 1: выпечка без духовки. Вариант 2: завтраки из остатков. Вариант 3: детская выпечка."
      ),
      user("да, давай второй вариант"),
      assistant("Отлично, рубрика «Завтраки из остатков» на январь."),
      user("распиши темы на первые четыре поста этой рубрики"),
    ],
    expected: [{ op: "add", keywords: [["остатк"], ["рубрик", "январ"]] }],
  },
];
