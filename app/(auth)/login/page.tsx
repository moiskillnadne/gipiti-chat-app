import { isSignupEnabled } from "@/server/flags";

import { loadSignInProviders } from "../_components/external/load-sign-in-providers";
import { parseSignInNotice } from "../_components/external/sign-in-notice-params";
import { LoginPageClient } from "./login-page-client";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [showSignup, providers, query] = await Promise.all([
    isSignupEnabled(),
    loadSignInProviders(),
    searchParams,
  ]);

  return (
    <LoginPageClient
      notice={parseSignInNotice(query.signin, query.via)}
      providers={providers}
      showSignup={showSignup}
    />
  );
}
