/**
 * Reads PNG files into pictures without going through a canvas: some browsers blur or scramble
 * pixels that are read back from a canvas (privacy settings), which would spoil exact colours.
 */
import { pack } from './colors';
import { bitmap, type Bitmap } from './surface';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const unzip = new DecompressionStream('deflate');
  const writer = unzip.writable.getWriter();
  // a broken file fails the reader below; these two would only report it a second time
  writer.write(data).catch(() => undefined);
  writer.close().catch(() => undefined);
  const parts: Uint8Array[] = [];
  const reader = unzip.readable.getReader();
  for (let step = await reader.read(); !step.done; step = await reader.read())
    parts.push(step.value);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((n, p) => (out.set(p, n), n + p.length), 0);
  return out;
}

/** Undo the row filters of the PNG format in place. */
function unfilter(raw: Uint8Array, stride: number, rows: number, step: number): Uint8Array {
  const out = new Uint8Array(stride * rows);
  for (let y = 0; y < rows; y++) {
    const type = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x]!;
      const left = x >= step ? out[y * stride + x - step]! : 0;
      const up = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const diag = x >= step && y > 0 ? out[(y - 1) * stride + x - step]! : 0;
      let add = 0;
      if (type === 1) add = left;
      else if (type === 2) add = up;
      else if (type === 3) add = (left + up) >> 1;
      else if (type === 4) {
        const p = left + up - diag;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - diag)];
        add = a <= b && a <= c ? left : b <= c ? up : diag;
      }
      out[y * stride + x] = v + add;
    }
  }
  return out;
}

/** Decode an indexed or 8-bit colour PNG. Pixels are either clear or fully solid. */
export async function decodePng(file: Uint8Array<ArrayBuffer>): Promise<Bitmap> {
  if (SIGNATURE.some((v, i) => file[i] !== v)) throw new Error('Not a PNG file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let at = 8;
  let [w, h, depth, type] = [0, 0, 0, 0];
  let palette: Uint8Array = new Uint8Array();
  let alpha: Uint8Array = new Uint8Array();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  while (at < file.length) {
    const size = view.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + size);
    if (name === 'IHDR') {
      w = view.getUint32(at + 8);
      h = view.getUint32(at + 12);
      depth = body[8]!;
      type = body[9]!;
      if (body[12] !== 0) throw new Error('Interlaced PNG files are not supported');
    } else if (name === 'PLTE') palette = body;
    else if (name === 'tRNS') alpha = body;
    else if (name === 'IDAT') parts.push(body);
    at += 12 + size;
  }
  const channels = { 2: 3, 3: 1, 6: 4 }[type];
  if (!channels || (type !== 3 && depth !== 8))
    throw new Error(`Unsupported PNG type ${type}/${depth}`);
  const packed = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((n, p) => (packed.set(p, n), n + p.length), 0);
  const stride = Math.ceil((w * channels * depth) / 8);
  const px = unfilter(await inflate(packed), stride, h, Math.max(1, (channels * depth) >> 3));
  const out = bitmap(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let c = 0;
      if (type === 3) {
        const bit = x * depth;
        const i = (px[y * stride + (bit >> 3)]! >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
        if ((alpha[i] ?? 255) >= 128)
          c = pack(palette[i * 3]!, palette[i * 3 + 1]!, palette[i * 3 + 2]!);
      } else {
        const i = y * stride + x * channels;
        if (channels === 3 || px[i + 3]! >= 128) c = pack(px[i]!, px[i + 1]!, px[i + 2]!);
      }
      out.data[y * w + x] = c;
    }
  return out;
}
