/** What a seeded account has of GIPITI's letters. */
import { randomUUID } from "node:crypto";

import { db } from "@/server/db/connection";
// biome-ignore lint/performance/noNamespaceImport: as the other seeds
import * as tables from "@/server/db/schema";

export const seedLetters = async (
  userId: string,
  email: string
): Promise<void> => {
  await db
    .insert(tables.emailState)
    .values({ userId, seriesStartedAt: new Date() });
  await db.insert(tables.emailConsent).values({
    userId,
    isGranted: true,
    email,
    source: "account",
    textVersion: "version",
  });
  await db.insert(tables.emailSend).values({
    userId,
    kind: "welcome",
    dedupeKey: randomUUID(),
    status: "sent",
  });
};
