/** The deck does not go onto this template. */
export class TemplateFitError extends Error {
  constructor() {
    super("The deck takes too many slides on this template");
    this.name = "TemplateFitError";
  }
}

/** The turn's time for templates ran out. */
export class TemplateTimeError extends Error {
  constructor() {
    super("The time for building on a template ran out");
    this.name = "TemplateTimeError";
  }
}

/** The largest file a chat is handed back; the worker holds to it too. */
export const MAX_TEMPLATE_DECK_BYTES = 30 * 1024 * 1024;
