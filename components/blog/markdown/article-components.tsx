import type { Element } from "hast";
import type {
  ComponentProps,
  ElementType,
  ReactElement,
  ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { ArticleCodeBlock } from "./article-code-block";
import { ArticleImage, ArticleLink, ArticleVideo } from "./article-media";
import { type NodeProps, readData } from "./element-data";

type Tag =
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "ol"
  | "ul"
  | "li"
  | "hr"
  | "blockquote"
  | "sup"
  | "sub";

/** A plain element with the classes the blog stylesheet expects around it. */
const styled = <TagName extends Tag>(
  tag: TagName,
  classes: string,
  name: string
) => {
  const StyledElement = ({
    node: _node,
    className,
    ...props
  }: ComponentProps<TagName> & NodeProps): ReactElement => {
    const HtmlTag = tag as ElementType;

    return (
      <HtmlTag
        className={cn(classes, className)}
        data-streamdown={name}
        {...props}
      />
    );
  };

  return StyledElement;
};

const isWhitespaceText = (child: Element["children"][number]): boolean =>
  child.type === "text" && child.value.trim() === "";

const containsOnlyImages = (node: Element | undefined): boolean => {
  const children = node?.children.filter((child) => !isWhitespaceText(child));

  return (
    Boolean(children?.length) &&
    Boolean(
      children?.every(
        (child) => child.type === "element" && child.tagName === "img"
      )
    )
  );
};

// A standalone image is a paragraph of its own: render it at the block level.
const Paragraph = ({
  node,
  children,
  ...props
}: ComponentProps<"p"> & NodeProps): ReactElement =>
  // biome-ignore lint/complexity/noUselessFragments: the children alone are not an element
  containsOnlyImages(node) ? <>{children}</> : <p {...props}>{children}</p>;

// `pre` is only the carrier of a code block: it renders the whole card.
const Pre = ({ node, children }: ComponentProps<"pre"> & NodeProps) => {
  const { codeBlock } = readData(node);

  return codeBlock ? (
    <ArticleCodeBlock {...codeBlock} />
  ) : (
    <pre>{children}</pre>
  );
};

const InlineCode = ({
  node: _node,
  className,
  ...props
}: ComponentProps<"code"> & NodeProps): ReactElement => (
  <code
    className={cn(
      "rounded bg-muted px-1.5 py-0.5 font-mono text-sm",
      className
    )}
    data-streamdown="inline-code"
    {...props}
  />
);

// `strong` stays the span Streamdown made of it, so the text looks as before.
const Strong = ({
  node: _node,
  className,
  ...props
}: ComponentProps<"span"> & NodeProps): ReactElement => (
  <span
    className={cn("font-semibold", className)}
    data-streamdown="strong"
    {...props}
  />
);

// Tables are styled by `article.css`; only the children and the column
// alignment are taken from the Markdown.
type TableProps = { children?: ReactNode };
type CellProps = TableProps & Pick<ComponentProps<"td">, "style">;

export const ARTICLE_COMPONENTS = {
  a: ArticleLink,
  img: ArticleImage,
  video: ArticleVideo,
  pre: Pre,
  code: InlineCode,
  p: Paragraph,
  strong: Strong,
  h1: styled("h1", "mt-6 mb-2 font-semibold text-3xl", "heading-1"),
  h2: styled("h2", "mt-6 mb-2 font-semibold text-2xl", "heading-2"),
  h3: styled("h3", "mt-6 mb-2 font-semibold text-xl", "heading-3"),
  h4: styled("h4", "mt-6 mb-2 font-semibold text-lg", "heading-4"),
  h5: styled("h5", "mt-6 mb-2 font-semibold text-base", "heading-5"),
  h6: styled("h6", "mt-6 mb-2 font-semibold text-sm", "heading-6"),
  ol: styled(
    "ol",
    "ml-4 list-outside list-decimal whitespace-normal",
    "ordered-list"
  ),
  ul: styled(
    "ul",
    "ml-4 list-outside list-disc whitespace-normal",
    "unordered-list"
  ),
  li: styled("li", "py-1", "list-item"),
  hr: styled("hr", "my-6 border-border", "horizontal-rule"),
  blockquote: styled(
    "blockquote",
    "my-4 border-muted-foreground/30 border-l-4 pl-4 text-muted-foreground italic",
    "blockquote"
  ),
  sup: styled("sup", "text-sm", "superscript"),
  sub: styled("sub", "text-sm", "subscript"),
  table: ({ children }: TableProps) => (
    <div className="article-table">
      <table>{children}</table>
    </div>
  ),
  thead: ({ children }: TableProps) => <thead>{children}</thead>,
  tbody: ({ children }: TableProps) => <tbody>{children}</tbody>,
  tr: ({ children }: TableProps) => <tr>{children}</tr>,
  th: ({ children, style }: CellProps) => (
    <th scope="col" style={style}>
      {children}
    </th>
  ),
  td: ({ children, style }: CellProps) => <td style={style}>{children}</td>,
};
