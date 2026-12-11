import type { Metadata } from "next";
import { canonicalUrl } from "@/lib/seo/site";

export const metadata: Metadata = {
  title: "Вход",
  description:
    "Войдите в свой аккаунт GIPITI для доступа к AI-чату с ChatGPT, Gemini, Claude и Grok",
  robots: { index: false, follow: true },
  // Every auth redirect appends a `callbackUrl`, and each variant serves
  // identical content. Pin the canonical so they collapse into one URL.
  // The page itself is noindex: login is not a landing, search should show the home page.
  alternates: { canonical: canonicalUrl("/login") },
  openGraph: {
    title: "Вход в GIPITI",
    description: "Войдите в свой аккаунт GIPITI для доступа к AI-чату",
    type: "website",
  },
};

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
