"use client";

import jsQR from "jsqr";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  CAMERA_START_TIMEOUT_MS,
  cameraInsecureMessage,
  cameraMessage,
  cameraSupported,
  cameraTimeoutMessage,
  cameraUnsupportedMessage,
} from "@/lib/camera";

type Props = {
  disabled?: boolean;
  // The decoded text is handed straight back to the form, which submits it
  // through the same server action the typed code uses.
  onCode: (code: string) => void;
};

type Status = "idle" | "starting" | "scanning";

// How often a frame is read. Twelve frames a second is enough for a code held
// still, and leaves the phone's main thread alone between reads.
const FRAME_INTERVAL_MS = 80;
const MAX_WIDTH = 640;

export function CheckInScanner({ disabled, onCode }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // A timer rather than requestAnimationFrame: nothing is drawn on screen, and
  // frames stop arriving from a tab that is hidden or dimmed.
  const frameRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handledRef = useRef(false);
  // Set when the wait timed out, so a stream that arrives afterwards is closed
  // rather than left running behind an idle button.
  const abandonedRef = useRef(false);
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);
  // Why the camera can never start here, if it cannot. Kept separate from the
  // message so the button can stop pretending it will do something.
  const [blocked, setBlocked] = useState<"insecure" | "unsupported" | null>(
    null,
  );

  const stop = useCallback(() => {
    if (frameRef.current !== null) {
      clearInterval(frameRef.current);
      frameRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStatus("idle");
  }, []);

  // Leaving the page with the camera on would keep the light on, so the stream
  // is always released on unmount.
  useEffect(() => stop, [stop]);

  // Say why the button cannot work before it is pressed. A phone opening the
  // app over plain HTTP on a LAN address has no camera at all, and a dead
  // button with no explanation looks like a broken page.
  useEffect(() => {
    // The two cases need different words: a missing API is not the same as a
    // browser withholding it because the page is not on HTTPS.
    if (!window.isSecureContext) {
      setBlocked("insecure");
      setMessage(cameraInsecureMessage());
      return;
    }
    if (
      !cameraSupported(
        navigator as unknown as { mediaDevices?: { getUserMedia?: unknown } },
        true,
      )
    ) {
      setBlocked("unsupported");
      setMessage(cameraUnsupportedMessage());
    }
  }, []);

  const read = useCallback(
    (code: string) => {
      if (handledRef.current) {
        return;
      }
      handledRef.current = true;
      stop();
      setMessage("Code read from the camera.");
      onCode(code);
    },
    [onCode, stop],
  );

  const tick = useCallback(
    () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < video.HAVE_CURRENT_DATA) {
        return;
      }
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) {
        return;
      }

      const scale = Math.min(1, MAX_WIDTH / Math.max(width, height));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) {
        return;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      // A ticket QR holds dark modules on a light background, so inverted
      // images are not worth the extra pass on every frame.
      const found = jsQR(
        context.getImageData(0, 0, canvas.width, canvas.height).data,
        canvas.width,
        canvas.height,
        { inversionAttempts: "dontInvert" },
      );
      if (found?.data) {
        read(found.data);
      }
    },
    [read],
  );

  const start = useCallback(async () => {
    setMessage(null);
    handledRef.current = false;
    abandonedRef.current = false;

    if (blocked === "insecure") {
      setMessage(cameraInsecureMessage());
      return;
    }
    if (
      blocked === "unsupported" ||
      !cameraSupported(
        navigator as unknown as { mediaDevices?: { getUserMedia?: unknown } },
        window.isSecureContext,
      )
    ) {
      setMessage(cameraUnsupportedMessage());
      return;
    }

    setStatus("starting");

    const request = navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
    const timer = setTimeout(() => {
      abandonedRef.current = true;
      setStatus("idle");
      setMessage(cameraTimeoutMessage());
    }, CAMERA_START_TIMEOUT_MS);

    try {
      const stream = await request;
      clearTimeout(timer);
      if (abandonedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stop();
        return;
      }
      video.srcObject = stream;
      await video.play();
      setStatus("scanning");
      frameRef.current = setInterval(tick, FRAME_INTERVAL_MS);
    } catch (error) {
      clearTimeout(timer);
      stop();
      setMessage(cameraMessage(error));
    }
  }, [blocked, stop, tick]);

  return (
    <div className="scanner">
      {/* The video is always mounted: the stream is attached while the status
          is still "starting", before anything is shown. */}
      <video
        ref={videoRef}
        className={
          status === "scanning"
            ? "scanner-video"
            : "scanner-video scanner-video-hidden"
        }
        playsInline
        muted
        aria-hidden="true"
      />

      {status === "scanning" ? (
        <div className="scanner-frame">
          <p className="hint">
            Hold the ticket&apos;s QR code inside the picture. It is submitted
            as soon as it reads.
          </p>
          <button
            className="btn btn-quiet"
            type="button"
            onClick={() => {
              stop();
              setMessage("Camera stopped.");
            }}
          >
            Stop camera
          </button>
        </div>
      ) : (
        <button
          className="btn btn-quiet"
          type="button"
          onClick={start}
          disabled={disabled || status === "starting" || blocked !== null}
        >
          {blocked === "insecure"
            ? "Camera needs HTTPS"
            : blocked === "unsupported"
              ? "Camera not available"
              : status === "starting"
                ? "Starting camera..."
                : "Scan with camera"}
        </button>
      )}

      {message ? (
        <p className="hint" role="status">
          {message}
        </p>
      ) : null}

      <canvas ref={canvasRef} className="scanner-canvas" aria-hidden />
    </div>
  );
}
