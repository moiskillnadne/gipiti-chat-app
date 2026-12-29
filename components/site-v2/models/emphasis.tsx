import type { ReactElement } from "react";

import { parseEmphasis } from "@/lib/marketing/model-landings";

/** Landing copy with `**bold**` markers, in the ink of the text around it. */
export const Emphasis = ({ text }: { text: string }): ReactElement => (
  <>
    {parseEmphasis(text).map((segment) =>
      segment.isBold ? (
        <b key={segment.id}>{segment.text}</b>
      ) : (
        <span key={segment.id}>{segment.text}</span>
      )
    )}
  </>
);
