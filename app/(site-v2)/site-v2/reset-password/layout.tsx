import type { Metadata } from "next";
import type { ReactElement, ReactNode } from "react";

import { metadata as oldMetadata } from "@/app/(auth)/reset-password/page";
import { AuthProviders } from "@/components/site-v2/auth/auth-providers";

export const metadata: Metadata = oldMetadata;

export default function ResetPasswordLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return <AuthProviders>{children}</AuthProviders>;
}
