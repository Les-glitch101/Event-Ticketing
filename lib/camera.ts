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

// Every message ends the same way: the typed code is still there, and it sits
// above the button rather than below it.
const FALLBACK = "You can still type the code above.";

export function cameraMessage(error: unknown) {
  const name = error instanceof Error ? error.name : "";

  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return `Camera permission was refused. Allow the camera for this site in the browser's settings, then try again. ${FALLBACK}`;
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

// This is the plain-HTTP case, and it is the one that reads like the app
// refusing a permission. It cannot ask: the browser removes the camera API
// from the page before any script runs, so the prompt never appears.
export function cameraInsecureMessage() {
  return `This page is on plain HTTP, and browsers only give the camera to an HTTPS page, so the permission prompt cannot appear at all. Open the app over HTTPS to scan, or type the code above.`;
}

export function cameraUnsupportedMessage() {
  return `This browser does not offer the camera to a web page. ${FALLBACK}`;
}

// Chrome can leave the request pending for ever when permission was denied
// earlier, so the wait is bounded rather than left to the promise.
export const CAMERA_START_TIMEOUT_MS = 10_000;

export function cameraTimeoutMessage() {
  return `The camera did not respond. ${FALLBACK}`;
}
