/**
 * Fill in the missing duration of a fragmented MP4 made by MediaRecorder.
 *
 * Chrome on Android records MP4 as a series of fragments (moof + mdat) and leaves the
 * duration in the header (moov) at 0. Many phone galleries then trust only the first
 * fragment and show a 34-second video as 6 seconds. This adds up the real length from
 * the fragments and writes it into mvhd, tkhd, mdhd and a new mehd box.
 *
 * Works on bytes only (no re-encoding), so it is fast and keeps the quality. If anything
 * looks unexpected it returns the input unchanged.
 * (Added for the Korean fork: not part of the original project.)
 */

const CONTAINERS = new Set(["moov", "trak", "mdia", "mvex", "moof", "traf"]);

function readBoxes(view, start, end) {
  const boxes = [];
  let i = start;
  while (i + 8 <= end) {
    let size = view.getUint32(i);
    const type = String.fromCharCode(
      view.getUint8(i + 4), view.getUint8(i + 5), view.getUint8(i + 6), view.getUint8(i + 7),
    );
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(i + 8));
      header = 16;
    } else if (size === 0) {
      size = end - i;
    }
    if (size < header || i + size > end) break;
    const box = { type, start: i, size, body: i + header, end: i + size };
    if (CONTAINERS.has(type)) box.children = readBoxes(view, box.body, box.end);
    boxes.push(box);
    i += size;
  }
  return boxes;
}

const find = (boxes, type) => (boxes || []).find((b) => b.type === type);
const findAll = (boxes, type) => (boxes || []).filter((b) => b.type === type);

/** Offset of the duration field in mvhd/tkhd/mdhd, its size, and the timescale offset. */
function fullBoxFields(view, box) {
  const version = view.getUint8(box.body);
  const big = version === 1;
  if (box.type === "tkhd") {
    // version, flags, creation, modification, track_ID, reserved, duration
    return { big, duration: box.body + (big ? 28 : 20) };
  }
  // mvhd and mdhd: version, flags, creation, modification, timescale, duration
  return {
    big,
    timescale: box.body + (big ? 20 : 12),
    duration: box.body + (big ? 24 : 16),
  };
}

function writeDuration(view, offset, big, value) {
  if (big) view.setBigUint64(offset, BigInt(value));
  else view.setUint32(offset, Math.min(value, 0xffffffff));
}

/** Total media duration per track id, summed from the fragments. */
function fragmentDurations(view, top, trexDefaults) {
  const totals = new Map();
  for (const moof of findAll(top, "moof")) {
    for (const traf of findAll(moof.children, "traf")) {
      const tfhd = find(traf.children, "tfhd");
      if (!tfhd) continue;
      const tfFlags = view.getUint32(tfhd.body) & 0xffffff;
      const trackId = view.getUint32(tfhd.body + 4);
      let p = tfhd.body + 8;
      if (tfFlags & 0x1) p += 8; // base_data_offset
      if (tfFlags & 0x2) p += 4; // sample_description_index
      let defaultDuration = trexDefaults.get(trackId) ?? 0;
      if (tfFlags & 0x8) defaultDuration = view.getUint32(p);

      const tfdt = find(traf.children, "tfdt");
      let time = 0;
      if (tfdt) {
        time = view.getUint8(tfdt.body) === 1
          ? Number(view.getBigUint64(tfdt.body + 4))
          : view.getUint32(tfdt.body + 4);
      }
      for (const trun of findAll(traf.children, "trun")) {
        const flags = view.getUint32(trun.body) & 0xffffff;
        const count = view.getUint32(trun.body + 4);
        let q = trun.body + 8;
        if (flags & 0x1) q += 4; // data_offset
        if (flags & 0x4) q += 4; // first_sample_flags
        const perSample =
          (flags & 0x100 ? 4 : 0) + (flags & 0x200 ? 4 : 0) + (flags & 0x400 ? 4 : 0) + (flags & 0x800 ? 4 : 0);
        for (let s = 0; s < count; s++) {
          time += flags & 0x100 ? view.getUint32(q) : defaultDuration;
          q += perSample;
        }
      }
      totals.set(trackId, Math.max(totals.get(trackId) ?? 0, time));
    }
  }
  return totals;
}

/**
 * @param {ArrayBuffer} buffer a recorded MP4 file
 * @returns {Uint8Array} the file with its duration filled in (or the input, unchanged)
 */
export function fixMp4Duration(buffer) {
  const input = new Uint8Array(buffer);
  try {
    const view = new DataView(buffer);
    const top = readBoxes(view, 0, buffer.byteLength);
    const moov = find(top, "moov");
    if (!moov || !find(top, "moof")) return input; // not fragmented: nothing to do
    const mvhd = find(moov.children, "mvhd");
    const mvex = find(moov.children, "mvex");
    if (!mvhd || !mvex) return input;

    const trexDefaults = new Map();
    for (const trex of findAll(mvex.children, "trex")) {
      trexDefaults.set(view.getUint32(trex.body + 4), view.getUint32(trex.body + 12));
    }
    const totals = fragmentDurations(view, top, trexDefaults);
    if (!totals.size) return input;

    const out = new Uint8Array(input); // copy, then patch in place
    const outView = new DataView(out.buffer);
    const mv = fullBoxFields(view, mvhd);
    const movieScale = view.getUint32(mv.timescale);
    if (!movieScale) return input;

    let movieDuration = 0;
    for (const trak of findAll(moov.children, "trak")) {
      const tkhd = find(trak.children, "tkhd");
      const mdhd = find(find(trak.children, "mdia")?.children, "mdhd");
      if (!tkhd || !mdhd) continue;
      const tk = fullBoxFields(view, tkhd);
      const trackId = view.getUint32(tkhd.body + (tk.big ? 20 : 12));
      const md = fullBoxFields(view, mdhd);
      const mediaScale = view.getUint32(md.timescale);
      const media = totals.get(trackId);
      if (!media || !mediaScale) continue;
      const inMovie = Math.round((media * movieScale) / mediaScale);
      writeDuration(outView, md.duration, md.big, media);
      writeDuration(outView, tk.duration, tk.big, inMovie);
      movieDuration = Math.max(movieDuration, inMovie);
    }
    if (!movieDuration) return input;
    writeDuration(outView, mv.duration, mv.big, movieDuration);

    // mvex/mehd: the fragment duration players read for fragmented files.
    const mehd = find(mvex.children, "mehd");
    if (mehd) {
      writeDuration(outView, mehd.body + 4, view.getUint8(mehd.body) === 1, movieDuration);
      return out;
    }
    // Insert a new mehd at the start of mvex. Fragments that address their data from
    // their own moof (Chrome sets default-base-is-moof) are unaffected by the shift.
    const usesAbsoluteOffsets = findAll(top, "moof").some((moof) =>
      findAll(moof.children, "traf").some((traf) => {
        const tfhd = find(traf.children, "tfhd");
        return tfhd && view.getUint32(tfhd.body) & 0x1;
      }),
    );
    if (usesAbsoluteOffsets || moov.end - moov.start !== moov.size) return out;
    if (view.getUint32(moov.start) === 1 || view.getUint32(mvex.start) === 1) return out;

    const box = new Uint8Array(20);
    const b = new DataView(box.buffer);
    b.setUint32(0, 20);
    box.set([0x6d, 0x65, 0x68, 0x64], 4); // "mehd"
    b.setUint32(8, 0x01000000); // version 1, flags 0
    b.setBigUint64(12, BigInt(movieDuration));

    const result = new Uint8Array(out.length + 20);
    result.set(out.subarray(0, mvex.body), 0);
    result.set(box, mvex.body);
    result.set(out.subarray(mvex.body), mvex.body + 20);
    const r = new DataView(result.buffer);
    r.setUint32(moov.start, moov.size + 20);
    r.setUint32(mvex.start, mvex.size + 20);
    return result;
  } catch (_error) {
    return input;
  }
}
