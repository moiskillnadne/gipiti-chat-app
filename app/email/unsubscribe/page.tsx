import { useTranslations } from "@/lib/i18n/translate";

import { getLinkButtonClass } from "../_components/link-card";
import { UnsubscribeView } from "../_components/unsubscribe-view";
import { LINK_ACTION_PATH } from "../_lib/link-actions-api";
import { getUnsubscribeState } from "../_lib/link-page-state";
import { readLinkPage } from "../_lib/read-link-page";

// Without JavaScript what needs a script is hidden, and a form takes its place.
const NO_SCRIPT_STYLE = "[data-js-only]{display:none}";

function NoScriptForm() {
  const t = useTranslations("emailPreferences.page");

  return (
    <noscript>
      <form action={LINK_ACTION_PATH} className="mt-6" method="post">
        <input name="action" type="hidden" value="unsubscribe" />
        <button className={getLinkButtonClass("ink")} type="submit">
          {t("noScriptAction")}
        </button>
      </form>
    </noscript>
  );
}

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ view, isHandled }, query] = await Promise.all([
    readLinkPage("unsubscribe"),
    searchParams,
  ]);
  const state = getUnsubscribeState({
    view,
    isHandled,
    hasFailed: query.failed !== undefined,
  });

  return (
    <>
      <UnsubscribeView
        initialCanResubscribe={
          view !== null && view !== "unreadable" && view.canResubscribe
        }
        initialEmail={view && view !== "unreadable" ? view.maskedEmail : ""}
        initialState={state}
      />
      <noscript>
        <style>{NO_SCRIPT_STYLE}</style>
      </noscript>
      {(state === "unsubscribing" || state === "failed") && <NoScriptForm />}
    </>
  );
}
