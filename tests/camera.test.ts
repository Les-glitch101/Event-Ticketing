import { describe, expect, it } from "vitest";

import {
  CAMERA_START_TIMEOUT_MS,
  cameraInsecureMessage,
  cameraMessage,
  cameraSupported,
  cameraTimeoutMessage,
  cameraUnsupportedMessage,
} from "@/lib/camera";

function error(name: string) {
  const failure = new Error("camera");
  failure.name = name;
  return failure;
}

const withCamera = {
  mediaDevices: { getUserMedia: () => undefined },
};

describe("camera support", () => {
  it("is offered when the browser exposes a camera in a secure context", () => {
    expect(cameraSupported(withCamera, true)).toBe(true);
  });

  it("is not offered outside a secure context, because the browser refuses", () => {
    expect(cameraSupported(withCamera, false)).toBe(false);
  });

  it("is not offered when there is no mediaDevices at all", () => {
    expect(cameraSupported({}, true)).toBe(false);
    expect(cameraSupported({ mediaDevices: {} }, true)).toBe(false);
  });

  it("says the typed code still works when the browser has no camera API", () => {
    expect(cameraUnsupportedMessage()).toMatch(/type the code above/i);
  });

  it("explains that plain HTTP removes the camera before a prompt can appear", () => {
    const message = cameraInsecureMessage();
    expect(message).toMatch(/plain HTTP/i);
    expect(message).toMatch(/HTTPS/);
    expect(message).toMatch(/permission prompt cannot appear/i);
    expect(message).toMatch(/type the code above/i);
  });
});

describe("camera failures", () => {
  it("names a refused permission and points at the typed code", () => {
    const message = cameraMessage(error("NotAllowedError"));
    expect(message).toMatch(/permission was refused/i);
    expect(message).toMatch(/type the code above/i);
  });

  it("names a missing camera", () => {
    expect(cameraMessage(error("NotFoundError"))).toMatch(/no camera/i);
    expect(cameraMessage(error("OverconstrainedError"))).toMatch(/no camera/i);
  });

  it("names a camera that is busy with another app", () => {
    expect(cameraMessage(error("NotReadableError"))).toMatch(/busy/i);
  });

  it("gives up after a bounded wait instead of waiting for ever", () => {
    expect(CAMERA_START_TIMEOUT_MS).toBe(10_000);
    expect(cameraTimeoutMessage()).toMatch(/did not respond/i);
    expect(cameraTimeoutMessage()).toMatch(/type the code above/i);
  });

  it("falls back to a plain sentence for anything unexpected", () => {
    expect(cameraMessage(error("SomethingElse"))).toMatch(
      /camera could not start/i,
    );
    expect(cameraMessage("not an error")).toMatch(/camera could not start/i);
    expect(cameraMessage(undefined)).toMatch(/type the code above/i);
  });
});
