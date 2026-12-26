/** The deck does not go onto this template. */
export class TemplateFitError extends Error {
  constructor() {
    super("The deck takes too many slides on this template");
    this.name = "TemplateFitError";
  }
}
