import keysStyles from "../../_components/api-keys.module.css";
import { splitCodeSegments } from "../../_lib/split-code-segments";

/** A message whose `code` pieces (marked with backticks) are drawn as code. */
export function RichLine({ message }: { message: string }) {
  return (
    <span>
      {splitCodeSegments(message).map((segment) =>
        segment.isCode ? (
          <code
            className={keysStyles.inlineCode}
            key={segment.text}
            translate="no"
          >
            {segment.text}
          </code>
        ) : (
          <span key={segment.text}>{segment.text}</span>
        )
      )}
    </span>
  );
}
