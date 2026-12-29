import { CodeIcon } from "lucide-react";
import type { ReactElement } from "react";
import { providerLogos } from "@/components/icons/logos";
import { findPostProvider } from "@/lib/blog/post-provider";

/** The picture of an article without a cover. */
export const PostIcon = ({
  title,
  size,
}: {
  title: string;
  size: number;
}): ReactElement => {
  const provider = findPostProvider(title);
  const Logo = provider ? providerLogos[provider] : null;

  return (
    <span aria-hidden="true">
      {Logo ? <Logo size={size} /> : <CodeIcon size={size} />}
    </span>
  );
};
