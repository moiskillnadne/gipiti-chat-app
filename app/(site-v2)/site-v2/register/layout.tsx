import type { Metadata } from "next";
import type { ReactElement, ReactNode } from "react";

import { metadata as oldMetadata } from "@/app/(auth)/register/layout";
import { AuthProviders } from "@/components/site-v2/auth/auth-providers";

export const metadata: Metadata = oldMetadata;

export default function RegisterLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return <AuthProviders>{children}</AuthProviders>;
}
