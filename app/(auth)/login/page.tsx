import { isSignupEnabled } from "@/server/flags";

import { loadSignInProviders } from "../_components/external/load-sign-in-providers";
import { readReturnTo } from "../_components/external/read-return-to";
import { parseSignInNotice } from "../_components/external/sign-in-notice-params";
import { LoginPageClient } from "./login-page-client";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const signup = isSignupEnabled();
  const [showSignup, { providers, isOff }, query] = await Promise.all([
    signup,
    loadSignInProviders(signup),
    searchParams,
  ]);

  return (
    <LoginPageClient
      notice={isOff ? null : parseSignInNotice(query.signin, query.via)}
      providers={providers}
      returnTo={readReturnTo(query.callbackUrl)}
      showSignup={showSignup}
    />
  );
}
