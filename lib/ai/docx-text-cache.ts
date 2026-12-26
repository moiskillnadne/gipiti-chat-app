import "server-only";

import { createDocumentTextCache } from "./document-text-cache";

export const docxTextCache = createDocumentTextCache();

export const resetDocxTextCache = (): void => {
  docxTextCache.clear();
};
