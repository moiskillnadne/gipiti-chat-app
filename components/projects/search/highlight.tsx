import type { TextSegment } from "../model/search";

/** A text with its search matches marked. */
export function Highlight({ segments }: { segments: TextSegment[] }) {
  return segments.map((segment) =>
    segment.isMatch ? (
      <mark
        className="rounded-[3px] bg-citrus-soft text-ink"
        key={segment.start}
      >
        {segment.text}
      </mark>
    ) : (
      <span key={segment.start}>{segment.text}</span>
    )
  );
}
