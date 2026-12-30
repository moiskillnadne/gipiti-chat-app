import { beforeEach, describe, expect, it, vi } from "vitest";

type ProviderOptions = {
  id?: string;
  authorize: (credentials: Record<string, unknown>) => Promise<unknown>;
};

const mocks = vi.hoisted(() => ({
  providers: [] as ProviderOptions[],
  redeemTicket: vi.fn(),
  getActiveUserSubscription: vi.fn(),
}));

vi.mock("next-auth", () => ({
  default: (config: { providers: ProviderOptions[] }) => {
    mocks.providers = config.providers;

    return { handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() };
  },
  CredentialsSignin: class {},
}));
vi.mock("next-auth/providers/credentials", () => ({
  default: (options: ProviderOptions) => options,
}));
vi.mock("@/server/modules/auth/secret", () => ({
  getAuthSecret: () => "secret",
}));
vi.mock("@/server/modules/auth/authenticate-credentials", () => ({
  authenticateCredentials: vi.fn(),
}));
vi.mock("@/server/modules/auth/external/tickets", () => ({
  redeemTicket: mocks.redeemTicket,
}));
vi.mock(
  "@/server/modules/subscription/queries/get-active-user-subscription",
  () => ({ getActiveUserSubscription: mocks.getActiveUserSubscription })
);
vi.mock("@/server/modules/users/queries/get-by-email", () => ({
  getUserByEmail: vi.fn(),
}));

await import("@/server/modules/auth/next-auth");

const [password, external] = mocks.providers;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getActiveUserSubscription.mockResolvedValue(null);
});

describe("the external-identity provider", () => {
  it("stands beside the password one, which keeps its id", () => {
    expect(password.id).toBeUndefined();
    expect(external.id).toBe("external-identity");
  });

  it("opens the account of the ticket with the version read with it", async () => {
    mocks.redeemTicket.mockResolvedValue({
      id: "user-1",
      email: "ivan@mail.ru",
      emailVerified: true,
      isTester: false,
      tokenVersion: 3,
    });

    expect(await external.authorize({ ticket: "ticket" })).toEqual({
      id: "user-1",
      email: "ivan@mail.ru",
      type: "regular",
      emailVerified: true,
      hasActiveSubscription: false,
      isTester: false,
      tokenVersion: 3,
    });
    expect(mocks.redeemTicket).toHaveBeenCalledExactlyOnceWith("ticket");
  });

  it("opens nothing for a ticket that names nobody", async () => {
    mocks.redeemTicket.mockResolvedValue(null);

    expect(await external.authorize({ ticket: "used" })).toBeNull();
    expect(mocks.getActiveUserSubscription).not.toHaveBeenCalled();
  });
});
