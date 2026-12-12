import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { VercelToolbar } from "@vercel/toolbar/next";
import type { Metadata, Viewport } from "next";
import { Fraunces, Geist_Mono, Rubik } from "next/font/google";
import { Toaster } from "sonner";
import { AnalyticsPageViews } from "@/components/analytics/analytics-page-views";
import { DomMutationGuard } from "@/components/dom-mutation-guard";
import { ErrorLogger } from "@/components/error-logger";
import { ReducedMotionConfig } from "@/components/reduced-motion-config";
import { UtmCapture } from "@/components/utm-capture";
import { YandexMetrika } from "@/components/yandex-metrika";
import { isProductionDeployment } from "@/server/env";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://gipiti.ru"),
  title: {
    default: "GIPITI - Агрегатор нейросетей. ChatGPT, Gemini, Claude и Grok.",
    template: "%s | GIPITI",
  },
  description:
    "GIPITI — платформа с доступом к лучшим AI-моделям: GPT-6, Gemini 3.1 Pro, Claude Opus 5.5 и Grok 4.7. Генерация текста, изображений, видео, кода, анализ документов.",
  keywords: [
    "GIPITI",
    "Гипити",
    "гипити",
    "гипити чат",
    "Джипити",
    "джипити",
    "джипити чат",
    "gipiti",
    "AI чат",
    "ChatGPT",
    "Gemini",
    "Claude",
    "Grok",
    "нейросеть",
    "искусственный интеллект",
    "генерация текста",
    "генерация изображений",
    "генерация видео",
    "генерация кода",
    "анализ документов",
  ],
  authors: [{ name: "GIPITI" }],
  creator: "GIPITI",
  icons: {
    icon: "/icon.png",
    apple: "/apple-icon.png",
  },
  openGraph: {
    type: "website",
    locale: "ru_RU",
    url: "https://gipiti.ru",
    siteName: "GIPITI",
    title: "GIPITI - Агрегатор нейросетей. ChatGPT, Gemini, Claude и Grok",
    description:
      "GIPITI — платформа с доступом к лучшим AI-моделям: GPT-6, Gemini 3.1 Pro, Claude Opus 5.5 и Grok 4.7. Генерация текста, изображений, видео, кода, анализ документов.",
  },
  twitter: {
    card: "summary_large_image",
    title: "GIPITI - Агрегатор нейросетей. ChatGPT, Gemini, Claude и Grok",
    description: "Доступ к лучшим AI-моделям в одном месте",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

// Fonts are declared once here so every route shares one @font-face set. Only
// Rubik (the body face) is preloaded: the other two are used on a handful of
// routes and were costing ~106 KB of high-priority preloads on the landing.
// `latin-ext` carries the ruble sign, which every page renders — without it
// the subset was discovered late, after CSS parsed.
const rubik = Rubik({
  subsets: ["latin", "latin-ext", "cyrillic"],
  display: "swap",
  variable: "--font-rubik",
  weight: ["300", "400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-geist-mono",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-fraunces",
  weight: ["300", "400", "500"],
  style: ["normal", "italic"],
});

const PAPER_THEME_COLOR = "#fafaf9";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // On Vercel the toolbar is auto-injected in preview deployments;
  // manual injection is only needed for local development.
  const shouldInjectToolbar = process.env.NODE_ENV === "development";

  return (
    <html
      className={`${rubik.variable} ${geistMono.variable} ${fraunces.variable} motion-safe:scroll-smooth`}
      lang="ru"
      suppressHydrationWarning
    >
      <head>
        <meta content={PAPER_THEME_COLOR} name="theme-color" />
      </head>
      <body className="antialiased" suppressHydrationWarning>
        <DomMutationGuard />
        <ErrorLogger />
        <UtmCapture />
        <AnalyticsPageViews />
        <SpeedInsights />
        <Toaster position="top-center" />
        <ReducedMotionConfig>{children}</ReducedMotionConfig>
        <Analytics />
        {isProductionDeployment && <YandexMetrika />}
        {shouldInjectToolbar && <VercelToolbar />}
      </body>
    </html>
  );
}
