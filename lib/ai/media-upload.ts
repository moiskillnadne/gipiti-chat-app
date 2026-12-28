import { type PutBlobResult, type PutCommandOptions, put } from "@vercel/blob";
import { applyImageWatermark } from "@/lib/ai/watermark";
import { generateUUID } from "@/lib/utils";
import { withBlobTimeLimit } from "@/server/integrations/blob/blob-time-limit";

// The blob SDK retries for minutes on its own, so every write has a limit.
const UPLOAD_TIMEOUT_MS = 60_000;
// A video is large: it gets more time for every megabyte, within a ceiling
// that leaves the turn time to finish.
const VIDEO_TIMEOUT_PER_MEGABYTE_MS = 2000;
const MAX_VIDEO_UPLOAD_TIMEOUT_MS = 300_000;
const BYTES_PER_MEGABYTE = 1024 * 1024;

export const videoUploadTimeoutMs = (sizeBytes: number): number =>
  Math.min(
    UPLOAD_TIMEOUT_MS +
      Math.ceil(sizeBytes / BYTES_PER_MEGABYTE) * VIDEO_TIMEOUT_PER_MEGABYTE_MS,
    MAX_VIDEO_UPLOAD_TIMEOUT_MS
  );

const putWithTimeLimit = (
  filename: string,
  body: Buffer,
  options: PutCommandOptions,
  timeoutMs = UPLOAD_TIMEOUT_MS
): Promise<PutBlobResult> =>
  withBlobTimeLimit(timeoutMs, (abortSignal) =>
    put(filename, body, { ...options, abortSignal })
  );

type UploadGeneratedImageOptions = {
  /** When true, composite the app logo watermark before uploading (free users). */
  watermark?: boolean;
};

/**
 * Upload a base64-encoded image to Vercel Blob and return its public URL.
 * Shared by the chat route's image handler and the generateImage tool.
 */
export async function uploadGeneratedImage(
  base64Data: string,
  mediaType: string,
  options?: UploadGeneratedImageOptions
): Promise<string> {
  let buffer: Buffer = Buffer.from(base64Data, "base64");
  if (options?.watermark) {
    buffer = await applyImageWatermark(buffer);
  }

  const extension = mediaType.split("/").at(1) ?? "png";
  const filename = `generated-${generateUUID()}.${extension}`;

  const { url } = await putWithTimeLimit(filename, buffer, {
    access: "public",
  });
  return url;
}

/**
 * Generate a unique id for tracking an image generation/edit chain.
 */
export function generateImageGenerationId(): string {
  return `img_${Date.now()}_${Math.random().toString(36).substring(7)}`;
}

/**
 * Upload raw video bytes to Vercel Blob as an mp4 and return its public URL.
 */
export async function uploadGeneratedVideo(
  videoData: Uint8Array
): Promise<string> {
  const buffer = Buffer.from(videoData);
  const filename = `generated-video-${generateUUID()}.mp4`;

  const { url } = await putWithTimeLimit(
    filename,
    buffer,
    {
      access: "public",
      contentType: "video/mp4",
    },
    videoUploadTimeoutMs(buffer.byteLength)
  );
  return url;
}

/**
 * Upload a generated PDF Buffer to Vercel Blob and return its public URL.
 * Shared by the generatePdf tool.
 */
export async function uploadGeneratedPdf(pdfData: Buffer): Promise<string> {
  const filename = `generated-${generateUUID()}.pdf`;

  const { url } = await putWithTimeLimit(filename, pdfData, {
    access: "public",
    contentType: "application/pdf",
  });
  return url;
}

/**
 * Upload a generated DOCX Buffer to Vercel Blob and return its public URL.
 * Shared by the generateDocx tool.
 */
export async function uploadGeneratedDocx(docxData: Buffer): Promise<string> {
  const filename = `generated-${generateUUID()}.docx`;

  const { url } = await putWithTimeLimit(filename, docxData, {
    access: "public",
    contentType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  return url;
}

/**
 * Upload a generated PPTX Buffer to Vercel Blob and return its public URL.
 * Used by the generatePptx tool.
 */
export async function uploadGeneratedPptx(pptxData: Buffer): Promise<string> {
  const filename = `generated-${generateUUID()}.pptx`;

  const { url } = await putWithTimeLimit(filename, pptxData, {
    access: "public",
    contentType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
  return url;
}

type TextFileUploadOptions = {
  /** File extension without the dot, e.g. "md" or "txt". */
  extension: string;
  /** Media type stored on the blob; charset is appended automatically. */
  contentType: string;
  /**
   * Prefix the file with a UTF-8 byte order mark. Excel on Windows assumes the
   * ANSI code page for BOM-less text files and renders Cyrillic as garbage, so
   * spreadsheet formats want it; Markdown/TXT tooling prefers no BOM.
   */
  withBom?: boolean;
};

/**
 * Upload generated text to Vercel Blob as a UTF-8 file and return its public
 * URL. Shared by every text-format document tool (Markdown, TXT).
 */
export async function uploadGeneratedTextFile(
  text: string,
  { extension, contentType, withBom = false }: TextFileUploadOptions
): Promise<string> {
  const filename = `generated-${generateUUID()}.${extension}`;
  const body = withBom ? `\uFEFF${text}` : text;

  const { url } = await putWithTimeLimit(filename, Buffer.from(body, "utf8"), {
    access: "public",
    contentType: `${contentType}; charset=utf-8`,
  });
  return url;
}

/** Upload generated Markdown as a .md file. Used by the generateMarkdown tool. */
export const uploadGeneratedMarkdown = (markdown: string): Promise<string> =>
  uploadGeneratedTextFile(markdown, {
    extension: "md",
    contentType: "text/markdown",
  });

/** Upload generated plain text as a .txt file. Used by the generateTxt tool. */
export const uploadGeneratedTxt = (text: string): Promise<string> =>
  uploadGeneratedTextFile(text, {
    extension: "txt",
    contentType: "text/plain",
  });

/**
 * Upload generated CSV as a .csv file (UTF-8 with BOM so Excel opens Cyrillic
 * correctly). Used by the generateCsv tool.
 */
export const uploadGeneratedCsv = (csv: string): Promise<string> =>
  uploadGeneratedTextFile(csv, {
    extension: "csv",
    contentType: "text/csv",
    withBom: true,
  });
