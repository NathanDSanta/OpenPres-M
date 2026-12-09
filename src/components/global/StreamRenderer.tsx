import { useEffect, useRef } from "react";
import { streamApi, useLive } from "@/api";
import { postBinary } from "@/api/server";
import { useMediaIndex } from "@/hooks/useMediaIndex";
import { useScene } from "@/hooks/useScene";
import { onAssetChange } from "@/lib/scene/assets";
import { drawScene, overlayMotion, type NativeVideo } from "@/lib/scene/draw";
import { startTicker } from "@/lib/ticker";
import type { StreamVideo } from "@/types";

/**
 * The server's hidden "stream graphics" window (open while the stream runs): draws the
 * streamed screen's slides, Bible, announcements, props and mask and sends that picture to
 * the backend whenever it changes. The backend draws the background, the camera and the
 * media layer itself (videos are decoded natively, at the stream's full frame rate, like
 * OBS does) and puts this picture on top.
 */
/**
 * The part of an RGBA picture that isn't transparent, on even pixels (the stream's colour is
 * in 2x2 blocks), or null when nothing is visible.
 */
function visiblePart(pixels: Uint8ClampedArray, width: number, height: number) {
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, width * height);
  // Alpha is the highest byte of each pixel's word on little-endian machines (all of ours).
  const visible = (i: number) => words[i] >>> 24 !== 0;
  let top = -1;
  let bottom = -1;
  let left = width;
  let right = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let first = -1;
    for (let x = 0; x < width; x++) {
      if (visible(row + x)) {
        first = x;
        break;
      }
    }
    if (first < 0) continue;
    if (top < 0) top = y;
    bottom = y;
    if (first < left) left = first;
    for (let x = width - 1; x > right; x--) {
      if (visible(row + x)) {
        right = x;
        break;
      }
    }
  }
  if (top < 0) return null;
  const x = left & ~1;
  const y = top & ~1;
  return { x, y, w: Math.min(width, (right + 2) & ~1) - x, h: Math.min(height, (bottom + 2) & ~1) - y };
}

/** Pixels of `part` copied out of a width-wide RGBA picture. */
function cut(pixels: Uint8ClampedArray, width: number, part: { x: number; y: number; w: number; h: number }) {
  const out = new Uint8ClampedArray(part.w * part.h * 4);
  for (let row = 0; row < part.h; row++) {
    const from = ((part.y + row) * width + part.x) * 4;
    out.set(pixels.subarray(from, from + part.w * 4), row * part.w * 4);
  }
  return out;
}

export default function StreamRenderer() {
  const { data: status } = useLive(() => streamApi.status(), [], ["stream"]);
  const video = status?.running ? status.video : null;
  if (!video) return null;
  return <OverlayLoop key={`${video.screen_id}-${video.width}x${video.height}@${video.fps}`} video={video} />;
}

function OverlayLoop({ video }: { video: StreamVideo }) {
  useMediaIndex();
  const { scene, offset } = useScene(video.screen_id);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const offsetRef = useRef(offset);
  offsetRef.current = offset;
  const dirty = useRef(true);

  useEffect(() => {
    dirty.current = true;
  }, [scene]);
  // Pictures and fonts that finish loading (camera frames don't matter: the camera is native).
  useEffect(() => onAssetChange(() => (dirty.current = true), { cameras: false }), []);

  useEffect(() => {
    const { width, height, fps } = video;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    let busy = false;
    let stopped = false;
    let last = 0;
    // Only the visible part is sent (lyrics: a fifth of the frame) while the server takes it;
    // an older one refuses it, and then gets the whole frame.
    let parts = true;
    // A worker-driven timer: keeps going while the window is minimised or covered.
    const stopTicker = startTicker(1000 / fps, () => {
      const current = sceneRef.current;
      if (busy || stopped || !current) return;
      const t = performance.now();
      const motion = overlayMotion(current);
      // Unchanged pictures are re-sent now and then, in case one was lost.
      const due = dirty.current || motion === "fast" || (motion === "slow" && t - last >= 250) || t - last >= 5000;
      if (!due) return;
      dirty.current = false;
      last = t;
      busy = true;

      const sw = current.screen.width;
      const sh = current.screen.height;
      const scale = Math.min(width / sw, height / sh);
      const ox = (width - sw * scale) / 2;
      const oy = (height - sh * scale) / 2;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.setTransform(scale, 0, 0, scale, ox, oy);
      let native: NativeVideo | null = null;
      drawScene(ctx, current, sw, sh, Date.now() + offsetRef.current, "stream", {
        nativeBase: true,
        onNativeVideo: (v) => (native = v),
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      let pixels: Uint8ClampedArray<ArrayBuffer>;
      try {
        pixels = ctx.getImageData(0, 0, width, height).data as Uint8ClampedArray<ArrayBuffer>;
      } catch (e) {
        // A picture without CORS taints the canvas: nothing can be read back.
        console.error("stream: cannot read the picture", e);
        busy = false;
        return;
      }
      const params: Record<string, string> = { w: String(width), h: String(height) };
      let body = pixels;
      const part = parts ? visiblePart(pixels, width, height) ?? { x: 0, y: 0, w: 0, h: 0 } : null;
      const sentPart = !!part && part.w * part.h < width * height * 0.85;
      if (part && sentPart) {
        body = cut(pixels, width, part);
        Object.assign(params, { x: String(part.x), y: String(part.y), pw: String(part.w), ph: String(part.h) });
      }
      const video = native as NativeVideo | null;
      if (video) {
        // A design's background video: the backend decodes it and puts it under the picture.
        params.lv = video.media_id;
        params.lx = String(Math.round(ox + video.x * scale));
        params.ly = String(Math.round(oy + video.y * scale));
        params.lw = String(Math.round(video.w * scale));
        params.lh = String(Math.round(video.h * scale));
        params.lfit = video.fit;
        params.lloop = String(video.loop);
      }
      void postBinary("/stream/overlay", body, params)
        .then((res) => {
          if (res.status === 410) stopped = true;
          else if (!res.ok) {
            if (sentPart && res.status === 400) parts = false;
            dirty.current = true;
          }
        })
        .catch(() => (dirty.current = true))
        .finally(() => (busy = false));
    });
    return stopTicker;
  }, [video]);

  return null;
}
