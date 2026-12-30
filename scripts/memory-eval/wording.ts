/**
 * Wording an account fact must not have: the subject there is always the user,
 * whose gender a fact may not show and who is never called «пользователь».
 * A heuristic over Russian word forms; the report lists what it counted.
 */
import { normalizeForComparison } from "@/server/modules/memory/normalize-text";

const NOT_LETTERS = /[^\p{L}]+/u;

/** The noun in any form; the adjective «пользовательский» is fine. */
const USER_NOUN = /^пользовател(ь|я|ю|ем|е|и|ей|ям|ями|ях)$/;

/** «переехал», «переехала», «занимался», «занималась». */
const PAST_TENSE = /^\p{L}+[аеиуыя]л(а)?(ся|сь)?$/u;

/** Nouns that end like a past tense. */
const NOUNS_LIKE_PAST =
  /^(материал|канал|журнал|персонал|сериал|сигнал|филиал|терминал|капитал|оригинал|минерал|квартал|портал|вокзал|финал|интервал|потенциал|функционал|ритуал|идеал|зеркал|бокал|отдел|раздел|предел|дел|тел|сел|мел|котел|пепел|ангел|правил|сил|пил|стул|формул|капсул|акул|тул|скал|шкал|похвал|урал|байкал|непал|зал|бал|вал|гул)а?$/;

/** Past tenses the pattern does not catch. */
const OTHER_PAST =
  /^(\p{L}*(шел|шла|шелся|шлась)|был|была|жил|жила|вел|вела|нес|несла|смог|смогла|привык|привыкла|вырос|выросла|увлекся|увлеклась|перевез|перевезла|перенес|перенесла)$/u;

/** «зарегистрирован», «образована» and the like. */
const PARTICIPLE = /^\p{L}+(ирован|ован|еван)а?$/u;

const GENDERED_WORDS = new Set(
  "женат замужем замужняя самозанятый самозанятая должен должна готов готова сам сама занят занята увлечен увлечена уверен уверена настроен настроена согласен согласна обязан обязана вынужден вынуждена оформлен оформлена подписан подписана".split(
    " "
  )
);

const isBadWord = (word: string): boolean =>
  USER_NOUN.test(word) ||
  GENDERED_WORDS.has(word) ||
  OTHER_PAST.test(word) ||
  PARTICIPLE.test(word) ||
  (PAST_TENSE.test(word) && !NOUNS_LIKE_PAST.test(word));

/** «С начала года» is the noun, «начала учить» is not. */
const FROM_THE_START = /(?<!\p{L})(с|до|от|для) начала/gu;

export const hasBadWording = (text: string): boolean =>
  normalizeForComparison(text)
    .replace(FROM_THE_START, "")
    .split(NOT_LETTERS)
    .some(isBadWord);
