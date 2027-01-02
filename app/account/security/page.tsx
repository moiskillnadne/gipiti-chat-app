import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import type {
  EmailPreferencesDto,
  SignInMethodsDto,
} from "@/client/shared/api/types";
import { getTranslations } from "@/lib/i18n/translate";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "@/server/http/with-login-redirect";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { SectionHeader } from "../_components/section-header";
import { requireAccountAccess } from "../_lib/require-account-access";
import { DataGroup } from "./_components/data-group";
import { DeleteAccountRow } from "./_components/delete-account-row";
import { DocumentsGroup } from "./_components/documents-group";
import { LettersGroup } from "./_components/letters-group";
import { SignInArea } from "./_components/sign-in-area";
import { SignOutRow } from "./_components/sign-out-row";
import { checkAccountDeletionFlag } from "./_lib/check-account-deletion-flag";
import { parseReturnNotice } from "./_lib/return-notice";

const DEFAULT_MINOR_UNITS = 2;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account.security");

  return { title: t("title") };
}

/** Null when it cannot be read: the client then reads it and can retry. */
const loadSignInMethods = async (): Promise<SignInMethodsDto | null> => {
  try {
    return await withLoginRedirect(() =>
      createServerCaller().me.signInMethods.list()
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error("[account] sign-in methods failed to load:", error);

    return null;
  }
};

/** Null when it cannot be read: the client then reads it. */
const loadEmailPreferences = async (): Promise<EmailPreferencesDto | null> => {
  try {
    return await withLoginRedirect(() =>
      createServerCaller().me.emailPreferences.get()
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error("[account] email preferences failed to load:", error);

    return null;
  }
};

export default async function AccountSecurityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAccountAccess();
  // Read from the database: the session's `emailVerified` is a sign-in snapshot.
  const [me, methods, letters, params, t, isDeletionEnabled] =
    await Promise.all([
      withLoginRedirect(() => createServerCaller().me.get()),
      loadSignInMethods(),
      loadEmailPreferences(),
      searchParams,
      getTranslations("account.security"),
      checkAccountDeletionFlag(),
    ]);
  const minorUnits =
    isDeletionEnabled && me.balance
      ? await getMinorUnits(me.balance.total.currencyCode)
      : DEFAULT_MINOR_UNITS;

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title={t("title")} />
      <SignInArea
        email={me.email}
        initialMethods={methods}
        isEmailVerified={me.emailVerified}
        returnNotice={parseReturnNotice(params)}
      />
      <LettersGroup initial={letters} />
      <DataGroup />
      <DocumentsGroup />
      <SignOutRow />
      {isDeletionEnabled && (
        <DeleteAccountRow email={me.email} minorUnits={minorUnits} />
      )}
    </div>
  );
}
