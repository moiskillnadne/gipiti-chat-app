import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

// The pages of the links in GIPITI's letters: public, outside any index, and
// sending their address to nobody.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function EmailLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <header className="flex px-4 pt-3 md:px-8 md:pt-6">
        <Link
          className="inline-flex min-h-11 items-center font-bold text-[19px] text-ink"
          href="/"
        >
          GIPITI
        </Link>
      </header>
      <main className="flex flex-1 flex-col items-center px-4 pt-[72px] pb-12 md:justify-center md:pt-12">
        <div className="w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}
