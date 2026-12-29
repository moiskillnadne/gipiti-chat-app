import { DEFAULT_REDIRECT_PATH } from "@/lib/auth/safe-redirect-path";

/** `/register`, with the address to carry to its sign-in buttons. */
export const buildRegisterHref = (returnTo: string | null): string =>
  returnTo && returnTo !== DEFAULT_REDIRECT_PATH
    ? `/register?${new URLSearchParams({ callbackUrl: returnTo })}`
    : "/register";
