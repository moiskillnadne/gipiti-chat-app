import type { Metadata } from "next";
import type { ReactNode } from "react";

// The pages of the links in GIPITI's letters: public, outside any index, and
// sending their address to nobody. Links out of them are plain `<a>`: a full
// load, so that "Back" asks the server again instead of restoring the page.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function EmailLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <header className="flex px-4 pt-3 md:px-8 md:pt-6">
        <a
          className="inline-flex min-h-11 items-center font-bold text-[19px] text-ink"
          href="/"
        >
          GIPITI
        </a>
      </header>
      <main className="flex flex-1 flex-col items-center px-4 pt-[72px] pb-12 md:justify-center md:pt-12">
        <div className="w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}
