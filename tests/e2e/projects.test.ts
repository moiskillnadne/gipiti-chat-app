import { randomUUID } from "node:crypto";

import { expect, type Page, type Route, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import { project, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { waitForToast } from "../helpers";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const PROJECT_URL_REGEX = /\/projects\/[0-9a-f-]{36}$/;
const PROJECTS_LIST_URL_REGEX = /\/projects$/;
const SEED_PASSWORD = "TestPassword123!";

const V1_PROJECTS_PATH = "/api/v1/projects";
const V1_UPLOADS_PATH = "/api/v1/uploads";
const PROJECT_FILES_PATH_REGEX = /^\/api\/v1\/projects\/[^/]+\/files$/;
const PROJECT_FILE_PATH_REGEX = /^\/api\/v1\/projects\/[^/]+\/files\/[^/]+$/;
const UPLOAD_COMPLETE_PATH_REGEX = /^\/api\/v1\/uploads\/([^/]+)\/complete$/;
const LEGACY_PROJECTS_PATH_REGEX = /^\/api\/projects(\/|$)/;
const LEGACY_UPLOAD_PATH = "/api/files/upload";

const LIMIT_TOAST_TEXT = "Достигнут лимит проектов: 100";

type RecordedRequest = {
  method: string;
  url: string;
  pathname: string;
  body: string | null;
};

/** One PUT the page tried to send to the file store, which the test caught. */
type StoreWrite = {
  url: string;
  headers: Record<string, string>;
  body: Buffer | null;
};

type StartedUploadAnswer = {
  id: string;
  upload: { method: string; url: string; headers: Record<string, string> };
};

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed projects");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

/** A verified account of its own, so projects of other specs stay out of the list. */
async function seedAccount(email: string): Promise<string> {
  const { client, db } = openDatabase();
  try {
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    return account.id;
  } finally {
    await client.end();
  }
}

async function seedProject(userId: string, name: string): Promise<string> {
  const { client, db } = openDatabase();
  try {
    const [created] = await db
      .insert(project)
      .values({ userId, name, contextEntries: [] })
      .returning({ id: project.id });
    return created.id;
  } finally {
    await client.end();
  }
}

/** The account's projects and uploads go with it (cascade). */
async function removeAccount(email: string): Promise<void> {
  const { client, db } = openDatabase();
  try {
    await db.delete(user).where(eq(user.email, email));
  } finally {
    await client.end();
  }
}

const recordRequests = (page: Page): RecordedRequest[] => {
  const recorded: RecordedRequest[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    recorded.push({
      method: request.method(),
      url: request.url(),
      pathname: url.pathname,
      body: request.postData(),
    });
  });
  return recorded;
};

const hasRequest = (
  requests: RecordedRequest[],
  method: string,
  pathname: string
): boolean =>
  requests.some(
    (request) => request.method === method && request.pathname === pathname
  );

const indexOfRequest = (
  requests: RecordedRequest[],
  predicate: (request: RecordedRequest) => boolean
): number => requests.findIndex(predicate);

const legacyRequests = (requests: RecordedRequest[]): RecordedRequest[] =>
  requests.filter(
    ({ pathname }) =>
      LEGACY_PROJECTS_PATH_REGEX.test(pathname) ||
      pathname === LEGACY_UPLOAD_PATH
  );

const jsonResponse = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "PUT, OPTIONS",
  "access-control-allow-headers": "*",
  "access-control-max-age": "600",
};

/**
 * Answers every PUT to another origin (the file store) itself, so no byte of
 * a test ever leaves the machine, and records what the page sent. Any other
 * cross-origin request goes on as usual.
 */
async function interceptStoreWrites(page: Page): Promise<StoreWrite[]> {
  const writes: StoreWrite[] = [];
  const pageOrigin = new URL(page.url() || "http://localhost").origin;
  await page.route(
    (url) => url.origin !== pageOrigin && url.protocol === "https:",
    async (route) => {
      const method = route.request().method();
      if (method === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      if (method !== "PUT") {
        await route.fallback();
        return;
      }
      writes.push({
        url: route.request().url(),
        headers: await route.request().allHeaders(),
        body: route.request().postDataBuffer(),
      });
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify({}),
      });
    }
  );
  return writes;
}

/** `POST /uploads/{id}/complete` answers as a store that has the file would. */
async function stubUploadCompletion(
  page: Page,
  describeFile: { name: string; mediaType: string; sizeBytes: number }
): Promise<void> {
  await page.route(
    (url) => UPLOAD_COMPLETE_PATH_REGEX.test(url.pathname),
    async (route) => {
      const uploadId =
        UPLOAD_COMPLETE_PATH_REGEX.exec(
          new URL(route.request().url()).pathname
        )?.[1] ?? "";
      await jsonResponse(route, 200, {
        id: uploadId,
        status: "ready",
        url: `https://e2e-store.public.blob.vercel-storage.com/u/e2e/${uploadId}/${describeFile.name}`,
        name: describeFile.name,
        mediaType: describeFile.mediaType,
        sizeBytes: describeFile.sizeBytes,
        isTruncated: false,
      });
    }
  );
}

/** Reads what the real `POST /uploads` answered, once the page has made the call. */
const waitForStartedUpload = async (
  page: Page
): Promise<StartedUploadAnswer> => {
  const response = await page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname === V1_UPLOADS_PATH &&
      candidate.request().method() === "POST"
  );
  return (await response.json()) as StartedUploadAnswer;
};

const expectStoreWriteMatches = (
  write: StoreWrite,
  started: StartedUploadAnswer,
  fileBytes: Buffer
): void => {
  expect(write.url).toBe(started.upload.url);
  // Exactly the headers the server returned, and nothing that identifies the user.
  for (const [name, value] of Object.entries(started.upload.headers)) {
    expect(write.headers[name.toLowerCase()]).toBe(value);
  }
  expect(write.headers.cookie).toBeUndefined();
  // The body carries no type of its own, so the browser adds no Content-Type.
  expect(write.headers["content-type"]).toBeUndefined();
  expect(write.body?.equals(fileBytes)).toBe(true);
};

test.describe("Projects and uploads on /api/v1", () => {
  let email = "";
  let userId = "";

  test.beforeEach(async ({ page }) => {
    email = `e2e-projects-${randomUUID().slice(0, 8)}@example.com`;
    userId = await seedAccount(email);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(email, SEED_PASSWORD);
    await page.waitForURL(CHAT_URL_REGEX, {
      timeout: TIMEOUTS.formSubmission,
    });
  });

  test.afterEach(async () => {
    await removeAccount(email);
  });

  test("creates, renames, pins and deletes a project without legacy calls", async ({
    page,
  }) => {
    const requests = recordRequests(page);
    const projectName = `E2E project ${randomUUID().slice(0, 6)}`;
    const renamedName = `${projectName} renamed`;

    // Create from the gallery: lands on the editor of the new project.
    await page.goto("/projects");
    await page.getByRole("button", { name: "Создать", exact: true }).click();
    await page.locator("#new-entity-name").fill(projectName);
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await page.waitForURL(PROJECT_URL_REGEX, {
      timeout: TIMEOUTS.formSubmission,
    });
    const projectId = page.url().split("/").at(-1) ?? "";
    const projectPath = `${V1_PROJECTS_PATH}/${projectId}`;
    await expect(page.locator(".editor-v1-name-input")).toHaveValue(
      projectName
    );

    // Rename: saved when the field loses focus, and still there after a reload.
    const renameSaved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        new URL(response.url()).pathname === projectPath
    );
    await page.locator(".editor-v1-name-input").fill(renamedName);
    await page.locator(".editor-v1-name-input").blur();
    expect((await renameSaved).ok()).toBe(true);
    await page.reload();
    await expect(page.locator(".editor-v1-name-input")).toHaveValue(
      renamedName
    );

    // Pin.
    const pinSaved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        new URL(response.url()).pathname === projectPath
    );
    await page.locator(".editor-v1-switch").click();
    expect((await pinSaved).ok()).toBe(true);
    await expect(page.locator(".editor-v1-switch.on")).toBeVisible();

    // Delete: back on the list, and the project is gone from it.
    const listReadsBeforeDelete = requests.filter(
      ({ method, pathname }) =>
        method === "GET" && pathname === V1_PROJECTS_PATH
    ).length;
    await page
      .locator(".editor-v1-save-bar")
      .getByRole("button", { name: "Удалить" })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Удалить" })
      .click();
    await page.waitForURL(PROJECTS_LIST_URL_REGEX, {
      timeout: TIMEOUTS.formSubmission,
    });
    // Wait for the refreshed list before asserting the card is gone: an empty
    // page would pass the check too.
    await expect
      .poll(
        () =>
          requests.filter(
            ({ method, pathname }) =>
              method === "GET" && pathname === V1_PROJECTS_PATH
          ).length
      )
      .toBeGreaterThan(listReadsBeforeDelete);
    await expect(page.getByText(renamedName)).toHaveCount(0);

    expect(hasRequest(requests, "POST", V1_PROJECTS_PATH)).toBe(true);
    expect(hasRequest(requests, "GET", V1_PROJECTS_PATH)).toBe(true);
    expect(hasRequest(requests, "GET", `${projectPath}/files`)).toBe(false);
    expect(
      requests
        .filter(
          ({ method, pathname }) =>
            method === "PATCH" && pathname === projectPath
        )
        .map(({ body }) => JSON.parse(body ?? "{}") as Record<string, unknown>)
    ).toEqual([{ name: renamedName }, { pinned: true }]);
    expect(hasRequest(requests, "DELETE", projectPath)).toBe(true);
    expect(legacyRequests(requests)).toEqual([]);
  });

  test("pins a project from the gallery card", async ({ page }) => {
    const requests = recordRequests(page);
    const projectName = `E2E pinned ${randomUUID().slice(0, 6)}`;
    const projectId = await seedProject(userId, projectName);

    await page.goto("/projects");
    const card = page
      .locator('[role="button"]')
      .filter({ hasText: projectName });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Закрепить" }).click();

    await expect(card.getByRole("button", { name: "Открепить" })).toBeVisible();
    const pinRequest = requests.find(
      ({ method, pathname }) =>
        method === "PATCH" && pathname === `${V1_PROJECTS_PATH}/${projectId}`
    );
    expect(JSON.parse(pinRequest?.body ?? "{}")).toEqual({ pinned: true });
    expect(legacyRequests(requests)).toEqual([]);
  });

  test("shows the project limit with its number when creating is refused", async ({
    page,
  }) => {
    await page.route(
      (url) => url.pathname === V1_PROJECTS_PATH,
      async (route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        await jsonResponse(route, 409, {
          defined: true,
          code: "CONFLICT",
          status: 409,
          message: "The project limit is reached.",
          data: { reason: "project_limit_reached", limit: 100 },
        });
      }
    );

    await page.goto("/projects");
    await page.getByRole("button", { name: "Создать", exact: true }).click();
    await page.locator("#new-entity-name").fill("E2E over the limit");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();

    await waitForToast(page, LIMIT_TOAST_TEXT);
    await expect(page).toHaveURL(PROJECTS_LIST_URL_REGEX);
  });

  test("attaches a file to a project and deletes it, with the bytes sent to the store only", async ({
    page,
  }) => {
    const requests = recordRequests(page);
    const projectId = await seedProject(
      userId,
      `E2E files ${randomUUID().slice(0, 6)}`
    );
    const fileBytes = Buffer.from("project notes, line one\n");
    const fileName = "brief.txt";
    const attachedFileId = randomUUID();

    await page.goto(`/projects/${projectId}`);
    const storeWrites = await interceptStoreWrites(page);
    await stubUploadCompletion(page, {
      name: fileName,
      mediaType: "text/plain",
      sizeBytes: fileBytes.length,
    });
    // The upload is not a real blob, so the attach and the delete are answered here.
    await page.route(
      (url) =>
        PROJECT_FILES_PATH_REGEX.test(url.pathname) ||
        PROJECT_FILE_PATH_REGEX.test(url.pathname),
      async (route) => {
        const method = route.request().method();
        if (method === "POST") {
          await jsonResponse(route, 201, {
            id: attachedFileId,
            name: fileName,
            sizeBytes: fileBytes.length,
            mediaType: "text/plain",
            url: `https://e2e-store.public.blob.vercel-storage.com/u/e2e/${fileName}`,
            createdAt: new Date().toISOString(),
          });
          return;
        }
        if (method === "DELETE") {
          await route.fulfill({ status: 204 });
          return;
        }
        await route.fallback();
      }
    );

    const started = waitForStartedUpload(page);
    await page.locator('input[type="file"]').setInputFiles({
      name: fileName,
      mimeType: "text/plain",
      buffer: fileBytes,
    });

    await expect(page.getByRole("link", { name: fileName })).toBeVisible();
    const startedUpload = await started;
    // The chip and the start answer can come before the page's PUT is seen.
    await expect.poll(() => storeWrites.length).toBe(1);
    await expect
      .poll(() =>
        hasRequest(
          requests,
          "POST",
          `${V1_UPLOADS_PATH}/${startedUpload.id}/complete`
        )
      )
      .toBe(true);
    expectStoreWriteMatches(storeWrites[0], startedUpload, fileBytes);

    const startIndex = indexOfRequest(
      requests,
      ({ method, pathname }) =>
        method === "POST" && pathname === V1_UPLOADS_PATH
    );
    const putIndex = indexOfRequest(
      requests,
      ({ method, url }) => method === "PUT" && url === startedUpload.upload.url
    );
    const completeIndex = indexOfRequest(
      requests,
      ({ method, pathname }) =>
        method === "POST" &&
        pathname === `${V1_UPLOADS_PATH}/${startedUpload.id}/complete`
    );
    const attachIndex = indexOfRequest(
      requests,
      ({ method, pathname }) =>
        method === "POST" &&
        pathname === `${V1_PROJECTS_PATH}/${projectId}/files`
    );
    expect(startIndex).toBeGreaterThanOrEqual(0);
    expect(putIndex).toBeGreaterThan(startIndex);
    expect(completeIndex).toBeGreaterThan(putIndex);
    expect(attachIndex).toBeGreaterThan(completeIndex);
    expect(JSON.parse(requests[startIndex].body ?? "{}")).toEqual({
      purpose: "project_file",
      filename: fileName,
      sizeBytes: fileBytes.length,
      mediaType: "text/plain",
    });
    expect(JSON.parse(requests[attachIndex].body ?? "{}")).toEqual({
      uploadId: startedUpload.id,
    });

    await page
      .getByRole("button", { name: `Удалить файл ${fileName}` })
      .click();
    await expect(page.getByRole("link", { name: fileName })).toHaveCount(0);
    expect(
      hasRequest(
        requests,
        "DELETE",
        `${V1_PROJECTS_PATH}/${projectId}/files/${attachedFileId}`
      )
    ).toBe(true);
    expect(legacyRequests(requests)).toEqual([]);
  });

  test("attaches a file in the composer and shows its chip, without sending a turn", async ({
    page,
  }) => {
    const requests = recordRequests(page);
    const fileBytes = Buffer.from("hello from the composer");
    const fileName = "notes.txt";

    await page.goto("/");
    const storeWrites = await interceptStoreWrites(page);
    await stubUploadCompletion(page, {
      name: fileName,
      mediaType: "text/plain",
      sizeBytes: fileBytes.length,
    });

    const started = waitForStartedUpload(page);
    await page.locator('input[type="file"]').first().setInputFiles({
      name: fileName,
      mimeType: "text/plain",
      buffer: fileBytes,
    });

    await expect(page.getByTestId("attachments-preview")).toContainText(
      fileName
    );
    const startedUpload = await started;
    // The chip and the start answer can come before the page's PUT is seen.
    await expect.poll(() => storeWrites.length).toBe(1);
    await expect
      .poll(() =>
        hasRequest(
          requests,
          "POST",
          `${V1_UPLOADS_PATH}/${startedUpload.id}/complete`
        )
      )
      .toBe(true);
    expectStoreWriteMatches(storeWrites[0], startedUpload, fileBytes);
    expect(
      JSON.parse(
        requests.find(
          ({ method, pathname }) =>
            method === "POST" && pathname === V1_UPLOADS_PATH
        )?.body ?? "{}"
      )
    ).toEqual({
      purpose: "chat_attachment",
      filename: fileName,
      sizeBytes: fileBytes.length,
      mediaType: "text/plain",
    });
    expect(
      hasRequest(
        requests,
        "POST",
        `${V1_UPLOADS_PATH}/${startedUpload.id}/complete`
      )
    ).toBe(true);
    expect(hasRequest(requests, "POST", "/api/chat")).toBe(false);
    expect(legacyRequests(requests)).toEqual([]);
  });
});
