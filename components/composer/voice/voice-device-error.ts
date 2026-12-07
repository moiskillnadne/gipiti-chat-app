/** What went wrong with the microphone, as far as the user can act on it. */
export type MicrophoneFailure =
  | "permission_denied"
  | "no_device"
  | "device_busy"
  | "unknown";

const errorNameOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "name" in error
    ? String(error.name)
    : "";

/** Sorts a `getUserMedia` / `AudioContext` failure by its DOMException name. */
export const classifyMicrophoneError = (error: unknown): MicrophoneFailure => {
  switch (errorNameOf(error)) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "permission_denied";
    case "NotFoundError":
    case "OverconstrainedError":
    case "DevicesNotFoundError":
      return "no_device";
    case "NotReadableError":
    case "AbortError":
    case "TrackStartError":
      return "device_busy";
    default:
      return "unknown";
  }
};
