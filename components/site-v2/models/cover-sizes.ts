/**
 * The CSS width of the picture to load for a frame that crops it
 * (`object-fit: cover`): a frame squarer than the render shows only its middle,
 * so the render has to be wider than the frame.
 */
export const toCoverWidth = (
  frame: { width: number; height: number },
  sample: { width: number; height: number }
): number =>
  Math.ceil(
    Math.max(frame.width, (frame.height * sample.width) / sample.height)
  );
