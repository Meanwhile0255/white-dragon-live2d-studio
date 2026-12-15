import { ByteWriter } from './binary';

/** One raster layer: straight (non-premultiplied) RGBA, placed at (left, top) on the document. */
export interface PsdLayer {
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  rgba: Uint8Array | Uint8ClampedArray;
  visible: boolean;
  /** 0..1 */
  opacity: number;
}

export interface PsdDocument {
  width: number;
  height: number;
  /** Bottom-most layer first. */
  layers: PsdLayer[];
  /** Flattened preview, straight RGBA, width * height * 4 bytes. */
  composite: Uint8Array | Uint8ClampedArray;
}

/** PackBits-encode one scanline (PSD "RLE" compression) and return the encoded byte count. */
function packBitsRow(src: Uint8Array, start: number, stride: number, count: number, out: ByteWriter): number {
  const before = out.length;
  let i = 0;
  while (i < count) {
    const v = src[start + i * stride];
    let run = 1;
    while (i + run < count && run < 128 && src[start + (i + run) * stride] === v) run++;
    if (run >= 3) {
      out.u8(257 - run);
      out.u8(v);
      i += run;
      continue;
    }
    // Literal run: stop before the next stretch of 3+ equal bytes.
    let lit = 0;
    const litStart = i;
    while (i < count && lit < 128) {
      const a = src[start + i * stride];
      if (
        i + 2 < count &&
        src[start + (i + 1) * stride] === a &&
        src[start + (i + 2) * stride] === a
      ) {
        break;
      }
      i++;
      lit++;
    }
    out.u8(lit - 1);
    for (let k = 0; k < lit; k++) out.u8(src[start + (litStart + k) * stride]);
  }
  return out.length - before;
}

/**
 * Write one channel plane as: [row byte counts][rows]. Returns the total bytes written.
 * `channelOffset` picks R/G/B/A out of the interleaved RGBA buffer.
 */
function writeRleChannel(
  rgba: Uint8Array,
  width: number,
  height: number,
  channelOffset: number,
  out: ByteWriter
): number {
  const before = out.length;
  const countsAt = out.length;
  out.zeros(height * 2);
  for (let y = 0; y < height; y++) {
    const n = packBitsRow(rgba, y * width * 4 + channelOffset, 4, width, out);
    out.patchU16(countsAt + y * 2, n);
  }
  return out.length - before;
}

function asU8(data: Uint8Array | Uint8ClampedArray): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/**
 * Minimal layered PSD (version 1, 8-bit RGB + transparency, PackBits) that Photoshop, Clip Studio,
 * Krita and Live2D Cubism Editor all read. No groups, masks or effects: one raster layer per part.
 */
export function writePsd(doc: PsdDocument): Uint8Array {
  if (doc.width > 30000 || doc.height > 30000) throw new Error('PSD canvas is limited to 30000 px');
  const w = new ByteWriter(1 << 22);

  // File header
  w.ascii('8BPS');
  w.u16(1);
  w.zeros(6);
  w.u16(4);
  w.u32(doc.height);
  w.u32(doc.width);
  w.u16(8);
  w.u16(3);

  w.u32(0); // color mode data
  w.u32(0); // image resources

  // Layer and mask information
  const sectionLenAt = w.length;
  w.u32(0);
  const layerInfoLenAt = w.length;
  w.u32(0);
  const layerInfoStart = w.length;

  // Negative count: the merged image's first alpha channel is its transparency.
  w.i16(-doc.layers.length);

  const channelIds = [-1, 0, 1, 2];
  const channelOffsets = [3, 0, 1, 2];
  const channelLenAt: number[][] = [];

  for (const layer of doc.layers) {
    w.i32(layer.top);
    w.i32(layer.left);
    w.i32(layer.top + layer.height);
    w.i32(layer.left + layer.width);
    w.u16(4);
    const lens: number[] = [];
    for (const id of channelIds) {
      w.i16(id);
      lens.push(w.length);
      w.u32(0);
    }
    channelLenAt.push(lens);
    w.ascii('8BIM');
    w.ascii('norm');
    w.u8(Math.round(Math.max(0, Math.min(1, layer.opacity)) * 255));
    w.u8(0); // clipping: base
    w.u8(layer.visible ? 0 : 2);
    w.u8(0);

    const extraLenAt = w.length;
    w.u32(0);
    const extraStart = w.length;
    w.u32(0); // layer mask data
    w.u32(0); // blending ranges
    // Pascal name, padded so (1 + length) is a multiple of 4. ASCII fallback; the real name is in 'luni'.
    const asciiName = layer.name.replace(/[^\x20-\x7e]/g, '_').slice(0, 255);
    w.u8(asciiName.length);
    w.ascii(asciiName);
    w.zeros((4 - ((1 + asciiName.length) % 4)) % 4);
    // Unicode layer name
    w.ascii('8BIM');
    w.ascii('luni');
    w.u32(4 + layer.name.length * 2);
    w.u32(layer.name.length);
    for (let i = 0; i < layer.name.length; i++) w.u16(layer.name.charCodeAt(i));
    w.patchU32(extraLenAt, w.length - extraStart);
  }

  // Channel image data, same order as the records
  doc.layers.forEach((layer, li) => {
    const rgba = asU8(layer.rgba);
    channelOffsets.forEach((offset, ci) => {
      const start = w.length;
      w.u16(1); // RLE
      writeRleChannel(rgba, layer.width, layer.height, offset, w);
      w.patchU32(channelLenAt[li][ci], w.length - start);
    });
  });

  if ((w.length - layerInfoStart) % 2 === 1) w.u8(0);
  w.patchU32(layerInfoLenAt, w.length - layerInfoStart);
  w.u32(0); // global layer mask info
  w.patchU32(sectionLenAt, w.length - sectionLenAt - 4);

  // Merged image: all row counts first (R, G, B, A), then all rows.
  w.u16(1);
  const composite = asU8(doc.composite);
  const countsAt = w.length;
  w.zeros(4 * doc.height * 2);
  for (let c = 0; c < 4; c++) {
    for (let y = 0; y < doc.height; y++) {
      const n = packBitsRow(composite, y * doc.width * 4 + c, 4, doc.width, w);
      w.patchU16(countsAt + (c * doc.height + y) * 2, n);
    }
  }

  return w.finish();
}
