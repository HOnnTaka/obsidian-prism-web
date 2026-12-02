// 零依赖 Node.js PNG 图标生成器（输出 16x16 / 48x48 / 128x128 几何黑曜棱镜晶钻图标）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter type 0
    rgba.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const len2 = vx * vx + vy * vy || 1e-6;
  const t = clamp((wx * vx + wy * vy) / len2, 0, 1);
  const dx = px - (ax + vx * t);
  const dy = py - (ay + vy * t);
  return Math.hypot(dx, dy);
}

function renderPrismIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const half = size * 0.5;
  const radius = size * 0.24;
  const boxHalf = size * 0.455;
  const aa = Math.max(0.75, size * 0.018);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = px + 0.5;
      const y = py + 0.5;
      const dx = Math.abs(x - half) - (boxHalf - radius);
      const dy = Math.abs(y - half) - (boxHalf - radius);
      const sdf = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
      const bgCov = 1 - smoothstep(-aa, aa, sdf);
      if (bgCov <= 0.001) continue;

      const nx = x / size;
      const ny = y / size;

      // Obsidian base gradient + cobalt/iris edge prism aura
      let r = 10 + 10 * (1 - ny);
      let g = 12 + 14 * (1 - ny);
      let b = 18 + 20 * (1 - ny);

      const bottomGlow = Math.exp(-Math.pow((ny - 0.88) * 3.8, 2)) * Math.exp(-Math.pow((nx - 0.5) * 2.2, 2));
      r += 42 * bottomGlow;
      g += 105 * bottomGlow;
      b += 220 * bottomGlow;

      // Subtle inner prism border
      const rim = Math.exp(-Math.pow((sdf + Math.max(1.0, size * 0.035)) / Math.max(0.9, size * 0.028), 2));
      const rimMix = clamp(nx * 0.65 + ny * 0.35, 0, 1);
      r += rim * (66 + 90 * rimMix);
      g += rim * (155 - 40 * rimMix);
      b += rim * 245;

      // 四面切割几何黑曜棱镜晶钻（对称菱形多面体 + 折射光带，无任何第三方商标元素）
      const cx = nx - 0.5;
      const cy = ny - 0.5;
      const rx = 0.255;
      const ry = 0.305;
      const diamondNorm = Math.abs(cx) / rx + Math.abs(cy) / ry;
      const facetEdge = (diamondNorm - 1.0) * 0.22;
      const diag1 = distToSegment(nx, ny, 0.50, 0.50 - ry, 0.50, 0.50 + ry);
      const diag2 = distToSegment(nx, ny, 0.50 - rx, 0.50, 0.50 + rx, 0.50);
      const innerCutL = distToSegment(nx, ny, 0.50, 0.50 - ry, 0.50 - rx * 0.42, 0.50);
      const innerCutR = distToSegment(nx, ny, 0.50, 0.50 - ry, 0.50 + rx * 0.42, 0.50);
      const ridgeDist = Math.min(diag1, diag2, innerCutL, innerCutR);

      const prismFill = 1 - smoothstep(-0.015, 0.015, facetEdge);
      const prismHalo = Math.exp(-Math.pow(Math.max(0, facetEdge) / 0.065, 2)) * 0.44;
      r += prismHalo * 72;
      g += prismHalo * 155;
      b += prismHalo * 255;

      if (prismFill > 0) {
        // 四象限差异化折射明暗面，呈现立体晶面切面感
        const upper = cy < 0 ? 1 : 0;
        const left = cx < 0 ? 1 : 0;
        let fr = 28;
        let fg = 58;
        let fb = 118;
        if (upper && left) {
          fr = 128 + 70 * (1 - ny);
          fg = 200 + 45 * (1 - ny);
          fb = 255;
        } else if (upper && !left) {
          fr = 88 + 42 * (1 - ny);
          fg = 148 + 48 * (1 - ny);
          fb = 248;
        } else if (!upper && left) {
          fr = 54 + 34 * (1 - ny);
          fg = 104 + 40 * (1 - ny);
          fb = 218;
        } else {
          fr = 38 + 30 * (1 - ny);
          fg = 64 + 32 * (1 - ny);
          fb = 165;
        }

        const specStreak = Math.exp(-Math.pow((cx * 0.9 + cy * 0.6 + 0.06) / 0.085, 2)) * 0.35;
        fr = clamp(fr + specStreak * 130, 0, 255);
        fg = clamp(fg + specStreak * 145, 0, 255);
        fb = clamp(fb + specStreak * 155, 0, 255);

        const edgeLine = 1 - smoothstep(0.012, 0.028, Math.abs(facetEdge));
        const ridgeLine = (1 - smoothstep(0.008, 0.022, ridgeDist)) * 0.72;
        const lineBoost = clamp(Math.max(edgeLine, ridgeLine), 0, 1);

        fr = fr * (1 - lineBoost * 0.55) + 218 * lineBoost * 0.55;
        fg = fg * (1 - lineBoost * 0.55) + 240 * lineBoost * 0.55;
        fb = fb * (1 - lineBoost * 0.55) + 255 * lineBoost * 0.55;

        r = r * (1 - prismFill) + fr * prismFill;
        g = g * (1 - prismFill) + fg * prismFill;
        b = b * (1 - prismFill) + fb * prismFill;
      }

      const idx = (py * size + px) * 4;
      buf[idx] = clamp(Math.round(r), 0, 255);
      buf[idx + 1] = clamp(Math.round(g), 0, 255);
      buf[idx + 2] = clamp(Math.round(b), 0, 255);
      buf[idx + 3] = clamp(Math.round(bgCov * 255), 0, 255);
    }
  }
  return buf;
}

export function generateIcons(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const sizes = [16, 48, 128];
  const files = [];
  for (const size of sizes) {
    const rgba = renderPrismIconRgba(size);
    const png = encodePngRgba(size, size, rgba);
    const filePath = path.join(outDir, `icon-${size}.png`);
    fs.writeFileSync(filePath, png);
    files.push({ size, filePath, bytes: png.length });
  }
  return files;
}
