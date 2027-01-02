import { SubscribeView } from "../_components/subscribe-view";
import { getSubscribeState } from "../_lib/link-page-state";
import { readLinkPage } from "../_lib/read-link-page";

export default async function SubscribePage() {
  const { view, fingerprint } = await readLinkPage("subscribe");

  return (
    <SubscribeView
      email={view && view !== "unreadable" ? view.maskedEmail : ""}
      fingerprint={fingerprint}
      initialState={getSubscribeState(view)}
    />
  );
}
