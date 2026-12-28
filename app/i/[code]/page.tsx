import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TrackedLink } from "@/components/analytics/tracked-link";
import { REFERRAL_BONUS_PERCENT } from "@/lib/billing/constants";
import { getTranslations } from "@/lib/i18n/translate";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";
import { InviteOffer } from "./_components/invite-offer";
import { LandingViewed } from "./_components/landing-viewed";
import { resolveInviteRedirect } from "./_lib/resolve-invite-redirect";

const BUTTON_CLASS =
  "flex min-h-12 items-center justify-center rounded-[12px] border px-4 text-center font-medium text-[15px] motion-safe:transition-colors";
const TEXT_LINK_CLASS =
  "inline-flex min-h-11 items-center underline underline-offset-4";

/** Never says who invited: a messenger shows this to anybody. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("inviteLanding");
  const title = t("metaTitle");
  const description = t("metaDescription", {
    percent: REFERRAL_BONUS_PERCENT,
  });

  return {
    title: { absolute: title },
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      type: "website",
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function InvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const destination = await resolveInviteRedirect(code);
  if (destination) {
    redirect(destination);
  }

  const t = await getTranslations("inviteLanding");

  return (
    <main className="min-h-dvh bg-paper px-4 pt-5 pb-8 text-ink">
      <LandingViewed />
      <div className="mx-auto flex max-w-[440px] flex-col gap-7">
        <div className="flex items-center justify-between">
          <Image
            alt="GIPITI"
            height={44}
            src="/icons/icon-128.png"
            width={44}
          />
          <Link className={`${TEXT_LINK_CLASS} text-[15px]`} href="/login">
            {t("login")}
          </Link>
        </div>
        <div className="flex flex-col gap-3">
          <h1 className="text-balance font-medium text-[32px] leading-[1.2]">
            {t("title")}
          </h1>
          <p className="text-base text-ink-2 leading-normal">{t("lede")}</p>
        </div>
        <InviteOffer />
        <div className="flex flex-col gap-2.5">
          <TrackedLink
            className={`${BUTTON_CLASS} border-ink bg-ink text-paper hover:bg-ink-2`}
            href="/register"
            placement="referral_landing"
          >
            {t("register")}
          </TrackedLink>
          <Link
            className={`${BUTTON_CLASS} border-rule-strong bg-card hover:border-ink`}
            href="/"
          >
            {t("explore")}
          </Link>
        </div>
        <p className="text-center text-ink-3 text-sm">
          <Link className={TEXT_LINK_CLASS} href="/legal/offer#referral">
            {t("rules")}
          </Link>
        </p>
      </div>
    </main>
  );
}
