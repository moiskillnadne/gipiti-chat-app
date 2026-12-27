import keysStyles from "@/components/api-docs/api-keys.module.css";
import { splitCodeSegments } from "@/lib/api-docs/split-code-segments";

/** A message whose `code` pieces (marked with backticks) are drawn as code. */
export function RichLine({ message }: { message: string }) {
  // The same text may appear twice in one line (" и "), so a segment is keyed
  // by where it starts in the message.
  let offset = 0;
  const keyedSegments = splitCodeSegments(message).map((segment) => {
    const key = `${offset}:${segment.text}`;
    offset += segment.text.length;
    return { ...segment, key };
  });

  return (
    <span>
      {keyedSegments.map((segment) =>
        segment.isCode ? (
          <code
            className={keysStyles.inlineCode}
            key={segment.key}
            translate="no"
          >
            {segment.text}
          </code>
        ) : (
          <span key={segment.key}>{segment.text}</span>
        )
      )}
    </span>
  );
}
