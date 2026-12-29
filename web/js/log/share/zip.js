/**
 * A small zip writer and reader, for the exercise list with its photos. Writing only stores
 * (photos do not shrink); reading also inflates what other programs packed. No DOM here.
 */
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files: [{ name, bytes: Uint8Array }] → Blob */
export function makeZip(files) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const { name, bytes } of files) {
    const n = new TextEncoder().encode(name);
    const head = (sig, size, extra) => {
      const v = new DataView(new ArrayBuffer(size));
      v.setUint32(0, sig, true);
      extra(v);
      return new Uint8Array(v.buffer);
    };
    // version, UTF-8 names, stored, no time, 1980-01-01, crc, sizes, name length
    const common = (v, o) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 0x0800, true);
      v.setUint16(o + 8, 0x21, true);
      v.setUint32(o + 10, crc32(bytes), true);
      v.setUint32(o + 14, bytes.length, true);
      v.setUint32(o + 18, bytes.length, true);
      v.setUint16(o + 22, n.length, true);
    };
    parts.push(head(0x04034b50, 30, (v) => common(v, 4)), n, bytes);
    const offset = at;
    central.push(head(0x02014b50, 46, (v) => (v.setUint16(4, 20, true), common(v, 6), v.setUint32(42, offset, true))), n);
    at += 30 + n.length + bytes.length;
  }
  const size = central.reduce((sum, p) => sum + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
}

const LIMIT = { files: 3000, bytes: 300 * 1024 * 1024 };

/** Names are UTF-8; older Windows programs write Korean ones as EUC-KR. */
function nameOf(bytes) {
  let s;
  try {
    s = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (_error) {
    s = new TextDecoder("euc-kr").decode(bytes);
  }
  return s.normalize("NFC").replace(/\\/g, "/");
}

async function inflate(bytes, max) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const out = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error("압축 파일이 깨졌어요");
    });
    if (done) break;
    size += value.length;
    if (size > max) throw new Error("압축 파일이 너무 커요");
    out.push(value);
  }
  return new Uint8Array(await new Blob(out).arrayBuffer());
}

/** @returns [{ name, bytes }] without folders and the hidden files of a Mac. */
export async function readZip(blob) {
  const all = new Uint8Array(await blob.arrayBuffer());
  const v = new DataView(all.buffer);
  let e = all.length - 22;
  while (e >= 0 && e > all.length - 66000 && v.getUint32(e, true) !== 0x06054b50) e -= 1;
  if (e < 0 || v.getUint32(e, true) !== 0x06054b50) throw new Error("압축 파일을 읽을 수 없어요");
  const count = v.getUint16(e + 10, true);
  if (!count) throw new Error("압축 파일이 비어 있어요");
  if (count > LIMIT.files) throw new Error("압축 파일 안에 파일이 너무 많아요");
  let p = v.getUint32(e + 16, true);
  let left = LIMIT.bytes;
  const out = [];
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > all.length || v.getUint32(p, true) !== 0x02014b50) throw new Error("압축 파일이 깨졌어요");
    const [flags, method] = [v.getUint16(p + 8, true), v.getUint16(p + 10, true)];
    const [packed, nameLen] = [v.getUint32(p + 20, true), v.getUint16(p + 28, true)];
    const [local, crc] = [v.getUint32(p + 42, true), v.getUint32(p + 16, true)];
    const name = nameOf(all.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (name.endsWith("/") || name.startsWith("__MACOSX/") || /(^|\/)\.(_|DS_Store)/.test(name)) continue;
    if (flags & 1) throw new Error("암호가 걸린 압축 파일이에요");
    if (local + 30 > all.length) throw new Error("압축 파일이 깨졌어요");
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = all.slice(from, from + packed);
    if (raw.length !== packed || (method !== 0 && method !== 8)) throw new Error("압축 파일을 읽을 수 없어요");
    const bytes = method ? await inflate(raw, left) : raw;
    if (crc32(bytes) !== crc) throw new Error("압축 파일이 깨졌어요");
    left -= bytes.length;
    if (left < 0) throw new Error("압축 파일이 너무 커요");
    out.push({ name, bytes });
  }
  return out;
}
