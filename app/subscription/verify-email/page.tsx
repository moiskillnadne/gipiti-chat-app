import { redirect } from "next/navigation";
import { EMAIL_CONFIRM_BONUS_MAJOR_UNITS } from "@/lib/billing/constants";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "@/server/http/with-login-redirect";
import { auth } from "@/server/modules/auth/next-auth";
import { getBalance } from "@/server/modules/billing/balance";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { VerifyEmailClient } from "./_components/verify-email-client";

export default async function VerifyEmailPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const userEmail = session.user.email ?? null;

  // Nothing to confirm once the address is verified (or missing entirely).
  if (session.user.emailVerified || userEmail === null) {
    return redirect("/subscription");
  }

  const me = await withLoginRedirect(() => createServerCaller().me.get());

  // A withheld account gets no email bonus, so the page promises none.
  if (me.signupBonuses === "withheld") {
    return <VerifyEmailClient bonusAmount={null} email={userEmail} />;
  }

  const balanceSummary = await getBalance(session.user.id);
  const currencyCode = balanceSummary?.currencyCode ?? "RUB";
  const minorUnits = balanceSummary ? await getMinorUnits(currencyCode) : 2;

  const bonusAmount = formatCurrency(
    majorToMinorUnits(EMAIL_CONFIRM_BONUS_MAJOR_UNITS, minorUnits),
    currencyCode,
    minorUnits
  );

  return <VerifyEmailClient bonusAmount={bonusAmount} email={userEmail} />;
}
