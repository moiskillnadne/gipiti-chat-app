// Plain JS (typed via JSDoc) so the hook runs on bare `node`.

/**
 * @typedef {object} ShellCommand
 * @property {string[]} words Program and arguments, without quotes and escapes.
 * @property {string[]} redirects Targets of `<` and `>`.
 * @property {Heredoc[]} heredocs Inputs written in the script itself.
 * @property {"open" | "close"} [boundary] Marks the edge of a subshell; such an entry has no words.
 */

/**
 * @typedef {object} Heredoc
 * @property {string} endMark
 * @property {boolean} isQuoted A quoted mark keeps the shell from expanding the body.
 * @property {string} body
 */

export class ShellSyntaxError extends Error {}

const SEPARATORS = new Set([";", "&", "|", "(", ")", "`", "\n"]);
const HEREDOC_PATTERN = /<<-?[ \t]*(["']?)\\?([A-Za-z_]\w*)\1/y;

const STREAM_NUMBER_PATTERN = /^\d+$/;
/**
 * Splits a shell command into its simple commands, in one pass. Command substitutions are
 * returned as commands too. A heredoc body stays with its command, which decides what it is.
 * @param {string} script
 * @param {boolean} [isLenient] Accept an open quote: a heredoc line need not be shell.
 * @returns {ShellCommand[]}
 */
export const splitShellCommands = (script, isLenient = false) => {
  const text = script.replaceAll("\\\n", "");
  /** @type {ShellCommand[]} */
  const commands = [];
  /** @type {string[]} */
  const substitutions = [];
  /** @type {Heredoc[]} */
  const openHeredocs = [];
  /** @type {ShellCommand} */
  let command = { words: [], redirects: [], heredocs: [] };
  /** @type {string | undefined} */
  let word;
  let isRedirectTarget = false;
  let isInBackticks = false;
  let position = 0;

  /** @param {"open" | "close"} boundary */
  const markSubshell = (boundary) => {
    commands.push({ words: [], redirects: [], heredocs: [], boundary });
  };

  const endWord = () => {
    if (word !== undefined) {
      (isRedirectTarget ? command.redirects : command.words).push(word);
      isRedirectTarget = false;
    }

    word = undefined;
  };
  const endCommand = () => {
    endWord();
    isRedirectTarget = false;

    // They run before the command that holds them, each in its own subshell.
    for (const substitution of substitutions.splice(0)) {
      markSubshell("open");
      commands.push(...splitShellCommands(substitution, true));
      markSubshell("close");
    }

    const { words, redirects, heredocs } = command;

    if (words.length + redirects.length + heredocs.length > 0) {
      commands.push(command);
    }

    command = { words: [], redirects: [], heredocs: [] };
  };
  /** @param {number} start Position of the opening quote. */
  const readQuoted = (start) => {
    const quote = text[start];
    const hasEscapes = quote === '"' || text[start - 1] === "$";
    let content = "";
    let substitutionStart = -1;
    let end = start + 1;

    for (; end < text.length && text[end] !== quote; end += 1) {
      const isSubstitution = text[end] === "`" || text.startsWith("$(", end);

      if (quote === '"' && substitutionStart < 0 && isSubstitution) {
        substitutionStart = content.length;
      }

      if (hasEscapes && text[end] === "\\") {
        end += 1;
      }

      content += text[end] ?? "";
    }

    if (end >= text.length && !isLenient) {
      throw new ShellSyntaxError("an open quote");
    }

    if (substitutionStart >= 0) {
      const inner = content.slice(substitutionStart);
      substitutions.push(inner.slice(inner.startsWith("`") ? 1 : 2));
    }

    word = `${word ?? ""}${content}`;
    position = end + 1;
  };
  /** Reads the bodies of the open heredocs, which start at `position`. */
  const readHeredocs = () => {
    for (const heredoc of openHeredocs.splice(0)) {
      const lines = [];

      while (position < text.length) {
        const newline = text.indexOf("\n", position);
        const lineEnd = newline < 0 ? text.length : newline;
        const line = text.slice(position, lineEnd);
        position = lineEnd + 1;

        if (line.trim() === heredoc.endMark) {
          break;
        }

        lines.push(line);
      }

      heredoc.body = lines.join("\n");
    }
  };

  while (position < text.length) {
    const character = text[position];
    HEREDOC_PATTERN.lastIndex = position;
    const heredoc = character === "<" ? HEREDOC_PATTERN.exec(text) : null;

    if (character === "'" || character === '"') {
      readQuoted(position);
    } else if (character === "\\") {
      word = `${word ?? ""}${text[position + 1] ?? ""}`;
      position += 2;
    } else if (heredoc && text[position - 1] !== "<") {
      endWord();
      const opened = {
        endMark: heredoc[2],
        isQuoted: heredoc[0].includes(heredoc[1] || "\\"),
        body: "",
      };
      command.heredocs.push(opened);
      openHeredocs.push(opened);
      position += heredoc[0].length;
    } else if (character === "#" && word === undefined) {
      const newline = text.indexOf("\n", position);
      position = newline < 0 ? text.length : newline;
    } else if (character === "<" || character === ">") {
      // `2>file`: the number names a stream, it is not an argument.
      word = STREAM_NUMBER_PATTERN.test(word ?? "") ? undefined : word;
      endWord();
      isRedirectTarget = true;
      position += text[position + 1] === "&" ? 2 : 1;
    } else if (character === "&" && text[position + 1] === ">") {
      endWord();
      position += 1;
    } else if (SEPARATORS.has(character)) {
      endCommand();
      position += 1;

      if (character === "`") {
        markSubshell(isInBackticks ? "close" : "open");
        isInBackticks = !isInBackticks;
      } else if (character === "(" || character === ")") {
        markSubshell(character === "(" ? "open" : "close");
      }

      if (character === "\n") {
        readHeredocs();
      }
    } else if (character === " " || character === "\t") {
      endWord();
      position += 1;
    } else {
      word = `${word ?? ""}${character}`;
      position += 1;
    }
  }

  endCommand();

  return commands;
};
