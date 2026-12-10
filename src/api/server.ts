import { isTauri } from "./transport";

/**
 * Binary resources (media files, camera frames, uploads, stream frames) go straight to the
 * local HTTP server. In the desktop app that needs its port and the internal key; in a
 * browser it is the same origin and the login cookie.
 */
let base = "";
let key = "";
let ready: Promise<void> | null = null;

export function initServer(force = false): Promise<void> {
  if (ready && !force) return ready;
  ready = (async () => {
    if (!isTauri()) return;
    const { invoke } = await import("@tauri-apps/api/core");
    const info = await invoke<{ port: number; key: string }>("local_server");
    base = `http://127.0.0.1:${info.port}`;
    key = info.key;
  })().catch((err) => {
    console.error("Could not reach the local server", err);
    ready = null;
  });
  return ready ?? Promise.resolve();
}

export function apiUrl(path: string, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params);
  if (key) query.set("k", key);
  const qs = query.toString();
  return `${base}/api${path}${qs ? `?${qs}` : ""}`;
}

export const mediaUrl = (id: string) => apiUrl(`/media/${id}/file`);
/** Only the parameters that are set, as text. */
const params = (all: Record<string, string | number | undefined>) =>
  Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));

/**
 * A camera's latest frame. `w`: how wide it's drawn (pixels), for a preview about that wide
 * instead of the camera's whole frame; `after`: the frame (`x-frame`) already drawn, to wait
 * for the next one. Older servers ignore both.
 */
export const cameraFrameUrl = (device: string, opts: { w?: number; after?: number } = {}) =>
  apiUrl("/devices/video/frame", params({ device, w: opts.w && Math.round(opts.w), after: opts.after }));
/** A camera as MJPEG for an <img>: `w` as above, `fps` frames a second at most. */
export const cameraMjpegUrl = (device: string, opts: { w?: number; fps?: number } = {}) =>
  apiUrl("/devices/video/mjpeg", params({ device, w: opts.w && Math.round(opts.w), fps: opts.fps }));

/** POSTs a file/blob as the raw request body; reports upload progress (0-1). */
export function uploadRaw<T>(
  path: string,
  params: Record<string, string>,
  body: Blob,
  onProgress?: (fraction: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl(path, params));
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.responseText ? (JSON.parse(xhr.responseText) as T) : (undefined as T));
      } else {
        let message = `Upload failed (${xhr.status})`;
        try {
          message = JSON.parse(xhr.responseText).error ?? message;
        } catch {
          /* not JSON */
        }
        reject(new Error(message));
      }
    };
    xhr.onerror = () => reject(new Error("Upload failed: the server could not be reached."));
    xhr.send(body);
  });
}

/** POSTs raw bytes. Query parameters go in `params` (the path must not carry its own). */
export async function postBinary(path: string, body: Blob | ArrayBufferView<ArrayBuffer>, params: Record<string, string> = {}): Promise<Response> {
  return fetch(apiUrl(path, params), { method: "POST", body, credentials: "include" });
}

/** A small picture of a picture or video for lists (rounded up to 160, 320, 480 or 640 wide). */
export const mediaThumbUrl = (id: string, w = 320) => apiUrl(`/media/${id}/thumb`, { w: String(Math.round(w)) });
