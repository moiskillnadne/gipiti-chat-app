import { redirect } from "next/navigation";
import { isSignupEnabled } from "@/server/flags";

import { loadSignInProviders } from "../_components/external/load-sign-in-providers";
import { RegisterPageClient } from "./register-page-client";

export default async function Page() {
  const [isEnabled, providers] = await Promise.all([
    isSignupEnabled(),
    loadSignInProviders(),
  ]);

  if (!isEnabled) {
    redirect("/login");
  }

  return <RegisterPageClient providers={providers} />;
}
