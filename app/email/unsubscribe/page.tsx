import { useTranslations } from "@/lib/i18n/translate";

import { getLinkButtonClass } from "../_components/link-button-class";
import { UnsubscribeView } from "../_components/unsubscribe-view";
import { LINK_ACTION_PATH } from "../_lib/link-actions-api";
import { getUnsubscribeState } from "../_lib/link-page-state";
import { readLinkPage } from "../_lib/read-link-page";

// Without JavaScript what needs a script is hidden, and a form takes its place.
const NO_SCRIPT_STYLE = "[data-js-only]{display:none}";

function NoScriptForm({ fingerprint }: { fingerprint: string }) {
  const t = useTranslations("emailPreferences.page");

  return (
    <noscript>
      <form action={LINK_ACTION_PATH} className="mt-6" method="post">
        <input name="action" type="hidden" value="unsubscribe" />
        <input name="fingerprint" type="hidden" value={fingerprint} />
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
  const [{ view, isHandled, fingerprint }, query] = await Promise.all([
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
        fingerprint={fingerprint}
        initialCanResubscribe={
          view !== null && view !== "unreadable" && view.canResubscribe
        }
        initialEmail={view && view !== "unreadable" ? view.maskedEmail : ""}
        initialState={state}
      />
      <noscript>
        <style>{NO_SCRIPT_STYLE}</style>
      </noscript>
      {(state === "unsubscribing" || state === "failed") && (
        <NoScriptForm fingerprint={fingerprint} />
      )}
    </>
  );
}
