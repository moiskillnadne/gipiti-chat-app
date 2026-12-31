/** The content of a seeded account: its words and files. */
import { randomUUID } from "node:crypto";

import { db } from "@/server/db/connection";
// biome-ignore lint/performance/noNamespaceImport: a row in almost every table
import * as tables from "@/server/db/schema";
import { TEST_STORE_ID } from "@/server/modules/uploads/__integration__/fake-blob-store";

const STORE = `https://${TEST_STORE_ID}.public.blob.vercel-storage.com`;

/** Returns the URLs of the files. */
export const seedContent = async (userId: string): Promise<string[]> => {
  const fileUrl = (name: string): string =>
    `${STORE}/u/${userId}/${randomUUID()}/${name}`;
  // A generated file lies in the root of the store: its name says nothing
  // about whose it is.
  const generated = `${STORE}/generated-${randomUUID()}-Zx9kQ2mVbT7pLc4HdN1sWa8R.png`;
  const [attached, uploaded, projectUrl] = [
    "attached.png",
    "uploaded.pdf",
    "project.txt",
  ].map(fileUrl);
  const pendingPathname = `u/${userId}/${randomUUID()}/pending.png`;

  const [project] = await db
    .insert(tables.project)
    .values({ userId, name: "name", contextEntries: ["words"] })
    .returning({ id: tables.project.id });
  const [file] = await db
    .insert(tables.projectFile)
    .values({
      userId,
      projectId: project.id,
      name: "project.txt",
      size: 1,
      mimeType: "text/plain",
      blobUrl: projectUrl,
      pathname: new URL(projectUrl).pathname.slice(1),
    })
    .returning({ id: tables.projectFile.id });
  await db
    .insert(tables.projectFileText)
    .values({ fileId: file.id, status: "ready", text: "words" });
  const upload = {
    userId,
    purpose: "chat_attachment" as const,
    filename: "uploaded.pdf",
    declaredMediaType: "application/pdf",
    declaredSizeBytes: 1,
    maxSizeBytes: 10,
    expiresAt: new Date(),
  };
  await db.insert(tables.upload).values([
    {
      ...upload,
      status: "ready",
      url: uploaded,
      pathname: new URL(uploaded).pathname.slice(1),
    },
    { ...upload, pathname: pendingPathname },
  ]);

  const chatId = randomUUID();
  const messageId = randomUUID();
  await db.insert(tables.chat).values({
    id: chatId,
    userId,
    title: "words",
    createdAt: new Date(),
    projectId: project.id,
  });
  await db.insert(tables.message).values({
    id: messageId,
    chatId,
    role: "user",
    parts: [{ type: "file", url: attached }],
    attachments: [],
    createdAt: new Date(),
  });
  await db.insert(tables.vote).values({ chatId, messageId, isUpvoted: true });
  await db.insert(tables.stream).values({ chatId, createdAt: new Date() });
  await db.insert(tables.messageReport).values({
    userId,
    chatId,
    messageId,
    reason: "other",
    comment: "words",
  });
  await db.insert(tables.document).values({
    userId,
    title: "words",
    kind: "image",
    content: generated,
    createdAt: new Date(),
  });

  const [memory] = await db
    .insert(tables.memory)
    .values({ userId })
    .returning({ id: tables.memory.id });
  await db.insert(tables.memoryFact).values({
    memoryId: memory.id,
    text: "words",
    kind: "profile" as never,
    origin: "user",
  });
  await db
    .insert(tables.chatMemoryState)
    .values({ chatId, memoryId: memory.id });

  return [
    attached,
    generated,
    uploaded,
    projectUrl,
    `${STORE}/${pendingPathname}`,
  ];
};
