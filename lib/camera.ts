// Camera support and error wording, kept out of the client component so the
// messages can be tested without a browser. Nothing here touches Prisma.

type NavigatorLike = {
  mediaDevices?: { getUserMedia?: unknown };
};

// Browsers only hand out a camera in a secure context, which includes
// localhost. The page says so up front rather than failing on the click.
export function cameraSupported(nav: NavigatorLike, secure: boolean) {
  return secure && typeof nav.mediaDevices?.getUserMedia === "function";
}

// Every message ends the same way: the typed code is still there. A camera is
// a shortcut, never the only way in.
const FALLBACK = "You can still type the code below.";

export function cameraMessage(error: unknown) {
  const name = error instanceof Error ? error.name : "";

  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return `Camera permission was refused. ${FALLBACK}`;
    case "NotFoundError":
    case "OverconstrainedError":
      return `No camera was found on this device. ${FALLBACK}`;
    case "NotReadableError":
    case "AbortError":
      return `The camera is busy or could not start. ${FALLBACK}`;
    default:
      return `The camera could not start. ${FALLBACK}`;
  }
}

export function cameraUnsupportedMessage() {
  return `This browser will not give a page the camera. ${FALLBACK}`;
}

// Chrome can leave the request pending for ever when permission was denied
// earlier, so the wait is bounded rather than left to the promise.
export const CAMERA_START_TIMEOUT_MS = 10_000;

export function cameraTimeoutMessage() {
  return `The camera did not respond. ${FALLBACK}`;
}
