/**
 * Writes every letter with invented data to files, to look at them.
 *
 *   npx tsx scripts/send-email-preview.ts <folder> [--app-url <url>]
 *   npx tsx scripts/send-email-preview.ts <folder> --send --to <address>
 *
 * Nothing is sent without `--send`, `--to` and the address typed once more.
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import { config } from "dotenv";

import type { RenderedEmail } from "@/server/modules/email/layout/render-email";
import { getLowBalanceEmail } from "@/server/modules/email/lifecycle/low-balance";
import { getModelsEmail } from "@/server/modules/email/lifecycle/models";
import { getSavingEmail } from "@/server/modules/email/lifecycle/saving";
import type { LifecycleEmailKind } from "@/server/modules/email/lifecycle/types";
import { getWelcomeEmail } from "@/server/modules/email/lifecycle/welcome";
import { getWinBackEmail } from "@/server/modules/email/lifecycle/win-back";
import { getEmailVerificationEmail } from "@/server/modules/email/templates/email-verification";

type Preview = {
  name: string;
  /** Null for the code letter, which is not one of the lifecycle letters. */
  kind: LifecycleEmailKind | null;
  email: RenderedEmail;
};

const USAGE =
  "Usage: npx tsx scripts/send-email-preview.ts <folder> [--app-url <url>] [--send --to <address>]";

const buildPreviews = (appUrl: string): Preview[] => {
  const context = {
    appUrl,
    unsubscribeUrl: `${appUrl}/email/unsubscribe?token=preview`,
    consentDate: new Date("2027-01-12T12:00:00Z"),
  };
  const subscribeUrl = `${appUrl}/email/subscribe?token=preview`;
  const lowBalance = { ...context, now: new Date("2027-01-24T08:00:00Z") };
  const winBack = {
    ...context,
    lastMessageAt: new Date("2027-01-14T12:00:00Z"),
  };

  return [
    {
      name: "code",
      kind: null,
      email: getEmailVerificationEmail({ code: "481205", appUrl }),
    },
    {
      name: "welcome",
      kind: "welcome",
      email: getWelcomeEmail({ appUrl, subscribeUrl, isSubscribed: false }),
    },
    {
      name: "welcome-subscribed",
      kind: "welcome",
      email: getWelcomeEmail({ appUrl, subscribeUrl, isSubscribed: true }),
    },
    { name: "models", kind: "models", email: getModelsEmail(context) },
    { name: "saving", kind: "saving", email: getSavingEmail(context) },
    {
      name: "low-balance",
      kind: "low_balance",
      email: getLowBalanceEmail({ ...lowBalance, balanceMinor: 6240 }),
    },
    {
      name: "low-balance-short",
      kind: "low_balance",
      email: getLowBalanceEmail({ ...lowBalance, balanceMinor: 340 }),
    },
    {
      name: "win-back",
      kind: "win_back",
      email: getWinBackEmail({ ...winBack, isAppPageShown: true }),
    },
    {
      name: "win-back-three",
      kind: "win_back",
      email: getWinBackEmail({ ...winBack, isAppPageShown: false }),
    },
  ];
};

const writePreviews = async (
  folder: string,
  previews: Preview[]
): Promise<void> => {
  await mkdir(folder, { recursive: true });
  await Promise.all(
    previews.flatMap(({ name, email }) => [
      writeFile(join(folder, `${name}.html`), email.html),
      writeFile(
        join(folder, `${name}.txt`),
        `Тема: ${email.subject}\n\n${email.text}\n`
      ),
    ])
  );
};

const isConfirmed = async (address: string): Promise<boolean> => {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const typed = await prompt.question(
      "This sends real letters. Type the address once more: "
    );

    return typed.trim() === address;
  } finally {
    prompt.close();
  }
};

const sendPreviews = async (
  address: string,
  previews: Preview[]
): Promise<void> => {
  config({ path: ".env.local" });

  // Imported here: these modules need the keys of `.env.local` to load.
  const { sendLifecycleEmail } = await import(
    "@/server/modules/email/send-lifecycle-email"
  );
  const { emailConfig, resend } = await import(
    "@/server/integrations/resend/client"
  );

  for (const { name, kind, email } of previews) {
    const idempotencyKey = `preview-${name}-${randomUUID()}`;

    if (kind === null) {
      const { error } = await resend.emails.send({
        from: `${emailConfig.appName} <${emailConfig.from}>`,
        replyTo: emailConfig.supportEmail,
        to: address,
        subject: email.subject,
        html: email.html,
        text: email.text,
      });
      console.log(`${name}: ${error ? error.name : "sent"}`);
      continue;
    }

    const common = { to: address, email, idempotencyKey };
    const result = await sendLifecycleEmail(
      kind === "welcome"
        ? { ...common, kind }
        : {
            ...common,
            kind,
            oneClickUnsubscribeUrl: `${emailConfig.appUrl}/api/email/unsubscribe?token=preview`,
          }
    );
    console.log(
      `${name}: ${result.status === "sent" ? "sent" : result.errorName}`
    );
  }
};

const main = async (): Promise<void> => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "app-url": { type: "string", default: "https://gipiti.ru" },
      send: { type: "boolean", default: false },
      to: { type: "string" },
    },
  });
  const [folder] = positionals;

  if (!folder || values.send !== Boolean(values.to)) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const previews = buildPreviews(values["app-url"]);
  await writePreviews(folder, previews);
  console.log(`Wrote ${previews.length} letters to ${folder}`);

  if (!(values.send && values.to)) {
    return;
  }

  if (!(await isConfirmed(values.to))) {
    console.error("The addresses differ. Nothing was sent.");
    process.exitCode = 1;
    return;
  }

  await sendPreviews(values.to, previews);
};

main().catch((error: unknown) => {
  console.error("Failed to make the previews:", error);
  process.exitCode = 1;
});
