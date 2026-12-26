import { POTX_MIME_TYPE, PPTX_MIME_TYPE } from "./presentation-types";

export type AttachAccept = "image" | "document" | "code";

export const ACCEPT_BY_KIND: Record<AttachAccept, string> = {
  image: "image/jpeg,image/png,image/webp",
  document: `application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,${PPTX_MIME_TYPE},${POTX_MIME_TYPE},.pptx,.potx,text/csv,text/tab-separated-values,.csv,.tsv`,
  code: "text/markdown,text/plain,.md,.markdown,.txt,.ts,.tsx,.js,.jsx,.json,.css,.html",
};

/**
 * What the camera is asked for. With `capture` some Android browsers open the
 * camera only for exactly this; a format a model cannot read is converted
 * before the upload.
 */
export const CAMERA_ACCEPT = "image/*";

/** The photo library. */
export const PHOTO_ACCEPT = ACCEPT_BY_KIND.image;

const PDF_ACCEPT_TOKEN = "application/pdf,";

/** The accept list of a kind; PDF is dropped for a model that rejects it. */
export const acceptFor = (
  kind: AttachAccept,
  isPdfSupported: boolean
): string =>
  isPdfSupported
    ? ACCEPT_BY_KIND[kind]
    : ACCEPT_BY_KIND[kind].replace(PDF_ACCEPT_TOKEN, "");

/** Every accepted type: «Файлы», «Файл или фото» and the input's default. */
export const buildAllAttachAccept = (isPdfSupported: boolean): string =>
  (["image", "document", "code"] as const)
    .map((kind) => acceptFor(kind, isPdfSupported))
    .join(",");

export const ALL_ATTACH_ACCEPT = buildAllAttachAccept(true);
