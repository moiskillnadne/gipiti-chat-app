import { redirect } from "next/navigation";
import { isSignupEnabled } from "@/server/flags";

import { loadSignInProviders } from "../_components/external/load-sign-in-providers";
import { readReturnTo } from "../_components/external/read-return-to";
import { RegisterPageClient } from "./register-page-client";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const signup = isSignupEnabled();
  const [isEnabled, { providers }, query] = await Promise.all([
    signup,
    loadSignInProviders(signup),
    searchParams,
  ]);

  if (!isEnabled) {
    redirect("/login");
  }

  return (
    <RegisterPageClient
      providers={providers}
      returnTo={readReturnTo(query.callbackUrl)}
    />
  );
}
