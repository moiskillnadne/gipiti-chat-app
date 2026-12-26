/** The presentations a chat takes, to read and to use as a template. */

export const PPTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export const POTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.template";

export const isPresentationMediaType = (mediaType: string): boolean =>
  mediaType === PPTX_MIME_TYPE || mediaType === POTX_MIME_TYPE;
