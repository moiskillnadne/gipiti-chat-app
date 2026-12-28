import { CodeBlockActions } from "@/components/blog/code-block-actions";

// Languages whose file extension is not their own name.
const FILE_EXTENSIONS: Record<string, string> = {
  bash: "sh",
  console: "sh",
  javascript: "js",
  markdown: "md",
  powershell: "ps1",
  python: "py",
  ruby: "rb",
  rust: "rs",
  shell: "sh",
  shellscript: "sh",
  typescript: "ts",
  zsh: "zsh",
};
const PLAIN_EXTENSION = "txt";

type ArticleCodeBlockProps = {
  code: string;
  language: string;
  highlightedHtml: string;
  downloadLabel: string;
  copyLabel: string;
};

/** A fenced code block: header with the language and buttons, then the code. */
export const ArticleCodeBlock = ({
  code,
  language,
  highlightedHtml,
  downloadLabel,
  copyLabel,
}: ArticleCodeBlockProps) => {
  const extension = language
    ? (FILE_EXTENSIONS[language] ?? language)
    : PLAIN_EXTENSION;

  return (
    <div
      className="my-4 w-full overflow-hidden rounded-xl border"
      data-code-block-container
      data-language={language}
    >
      <div
        className="flex items-center justify-between bg-muted/80 p-3 text-muted-foreground text-xs"
        data-code-block-header
        data-language={language}
      >
        <span className="ml-1 font-mono lowercase">{language}</span>
        <div className="flex items-center gap-2">
          <CodeBlockActions
            code={code}
            copyLabel={copyLabel}
            downloadLabel={downloadLabel}
            fileName={`file.${extension}`}
          />
        </div>
      </div>
      <div className="w-full">
        <div className="min-w-full">
          <div
            className="overflow-x-auto border-t"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: Shiki output, which escapes the code
            dangerouslySetInnerHTML={{ __html: highlightedHtml }}
            data-code-block
            data-language={language}
            data-streamdown="code-block"
          />
        </div>
      </div>
    </div>
  );
};
