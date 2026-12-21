/**
 * "뼈대 영상 저장": turn an analysed gallery video into an MP4 with the skeleton and the HUD
 * drawn on it (added for the Korean fork).
 *
 * The pose model does not run again: every frame of the analysis is kept (frameLog, 30 per
 * second), so each output frame is the video at that time + what was found there. Frames are
 * encoded with WebCodecs and packed into an MP4 by mp4-muxer, so it is exact (30 fps, no frame
 * dropped or doubled) and can go faster than playing the video. No sound.
 */

const FPS = 30;
const MAX_SIDE = 1920; // a 4K phone video becomes 1080p: smaller file, quicker to make and send
const KEY_EVERY = 2 * FPS;

/** H.264 first (every gallery plays it), then VP9 in MP4. Returns { config, muxCodec } or null. */
export async function pickEncoder(width, height, VideoEncoder = globalThis.VideoEncoder) {
  if (!VideoEncoder?.isConfigSupported) return null;
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level = mbs <= 3600 ? "1f" : mbs <= 8192 ? "28" : mbs <= 8704 ? "2a" : "33";
  const bitrate = Math.round(Math.min(10e6, Math.max(2e6, width * height * FPS * 0.12)));
  const tries = [
    ...["6400", "4d00", "4200"].map((p) => ({ codec: `avc1.${p}${level}`, muxCodec: "avc", avc: { format: "avc" } })),
    { codec: "vp09.00.40.08", muxCodec: "vp9" },
  ];
  for (const { muxCodec, ...extra } of tries) {
    const config = { width, height, bitrate, framerate: FPS, latencyMode: "quality", ...extra };
    try {
      const { supported } = await VideoEncoder.isConfigSupported(config);
      if (supported) return { config, muxCodec };
    } catch (_error) {
      /* try the next one */
    }
  }
  return null;
}

/** Output size: the video's own, long side at most MAX_SIDE, both sides even. */
export function outputSize(w, h) {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const even = (n) => Math.max(2, 2 * Math.round((n * k) / 2));
  return { width: even(w), height: even(h) };
}

/**
 * Make the video. Options:
 *   video       the <video> with the analysed file
 *   frames      frameLog (frames[i] is at i / 30 s)
 *   seek(t)     moves the video to t and resolves when that frame is shown
 *   drawOverlay(ctx, frame, w, h)   skeleton, in the video's own pixels (clears its canvas)
 *   drawHud(ctx, frame, w, h, t)    count etc., in output pixels, on top
 *   onProgress(0..1), signal (AbortSignal)
 * Resolves to a Blob (video/mp4), or rejects (AbortError when cancelled).
 */
export async function exportSkeletonVideo({ video, frames, seek, drawOverlay, drawHud, onProgress = () => {}, signal }) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || !frames?.length) throw new Error("no video");
  const { width, height } = outputSize(vw, vh);
  const pick = await pickEncoder(width, height);
  if (!pick) throw Object.assign(new Error("이 기기는 영상 만들기를 지원하지 않아요"), { name: "NotSupportedError" });
  const { Muxer, ArrayBufferTarget } = await import("../vendor/mp4-muxer.js");

  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const octx = out.getContext("2d", { alpha: false });
  const layer = document.createElement("canvas"); // the skeleton at the video's size, like the screen
  layer.width = vw;
  layer.height = vh;
  const lctx = layer.getContext("2d");

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: pick.muxCodec, width, height, frameRate: FPS },
    fastStart: "in-memory", // moov first: galleries and messengers can play it right away
    firstTimestampBehavior: "offset",
  });
  let failed = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (failed = e),
  });
  encoder.configure(pick.config);

  const stop = () => {
    if (encoder.state !== "closed") encoder.close();
  };
  try {
    const step = 1e6 / FPS;
    for (let i = 0; i < frames.length; i++) {
      if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
      if (failed) throw failed;
      const t = i / FPS;
      await seek(Math.min(t, video.duration || t));
      octx.drawImage(video, 0, 0, width, height);
      drawOverlay(lctx, frames[i], vw, vh);
      octx.drawImage(layer, 0, 0, width, height);
      drawHud(octx, frames[i], width, height, t);
      const frame = new VideoFrame(out, { timestamp: Math.round(i * step), duration: Math.round(step) });
      encoder.encode(frame, { keyFrame: i % KEY_EVERY === 0 });
      frame.close();
      // don't let the encoder fall far behind (memory)
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
      if (i % 5 === 0) onProgress(i / frames.length);
    }
    await encoder.flush();
    if (failed) throw failed;
    muxer.finalize();
    onProgress(1);
    return new Blob([muxer.target.buffer], { type: "video/mp4" });
  } finally {
    stop();
  }
}
