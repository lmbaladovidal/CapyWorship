/**
 * CapyWorship - Generador de Código QR (ISO/IEC 18004, Byte Mode, EC Level L, Versiones 1-6)
 * 100% offline, sin dependencias externas, salida SVG nítida para escanear desde celulares.
 */

// Tabla para versiones 1..6 con nivel de corrección L (1 bloque en v1..v5, 2 bloques en v6)
const QR_VERSIONS_L = [
  null,
  { size: 21, totalCodewords: 26, dataCodewords: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { size: 25, totalCodewords: 44, dataCodewords: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { size: 29, totalCodewords: 70, dataCodewords: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { size: 33, totalCodewords: 100, dataCodewords: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { size: 37, totalCodewords: 134, dataCodewords: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { size: 41, totalCodewords: 172, dataCodewords: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] }
];

// GF(256) tablas con polinomio primitivo 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Array(ecLen).fill(0);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.shift();
    rem.push(0);
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function encodeUtf8Bytes(text) {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(String(text || '')));
  }
  const str = unescape(encodeURIComponent(String(text || '')));
  const out = [];
  for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i));
  return out;
}

function buildDataCodewords(bytes, capacity) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  // Mode indicator: Byte mode (0100)
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1-9)
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  // Terminator (up to 4 zeros)
  const maxBits = capacity * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    codewords.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < capacity) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx++;
  }
  return codewords;
}

export function buildQrMatrix(text) {
  const bytes = encodeUtf8Bytes(text);
  let version = 1;
  while (version <= 6 && bytes.length + 2 > QR_VERSIONS_L[version].dataCodewords) {
    version++;
  }
  if (version > 6) {
    throw new Error('Texto demasiado largo para QR v1-v6');
  }
  const spec = QR_VERSIONS_L[version];
  const size = spec.size;

  // 1. Codewords + ECC (con soporte de bloques intercalados para v6)
  const dataCW = buildDataCodewords(bytes, spec.dataCodewords);
  const blockDataLen = spec.dataCodewords / spec.blocks;
  const dataBlocks = [];
  const eccBlocks = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataCW.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
  }
  const finalCodewords = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) finalCodewords.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) finalCodewords.push(eccBlocks[b][i]);
  }

  // 2. Matriz y máscara de funciones
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separadores
  const placeFinder = (row, col) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = row + dr;
        const c = col + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns (v2..v6)
  for (const r of spec.align) {
    for (const c of spec.align) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Dark module
  setFunc(size - 8, 8, true);

  // Reservar área de Format Info
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }

  // 3. Colocar bits en zigzag con máscara 0: (r + c) % 2 === 0
  let bitIndex = 0;
  const totalBits = finalCodewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = (((right + 1) >>> 1) & 1) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const cw = finalCodewords[bitIndex >>> 3];
          dark = ((cw >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        if ((r + c) % 2 === 0) dark = !dark;
        modules[r][c] = dark ? 1 : 0;
      }
    }
  }

  // 4. Escribir Format Info para EC Level L (01) + Mask 0 (000) -> 01000 -> BCH + mask 0x5412 = 0x77C4
  const FORMAT_L_MASK0 = 0x77c4;
  for (let i = 0; i <= 5; i++) modules[8][i] = (FORMAT_L_MASK0 >>> (14 - i)) & 1;
  modules[8][7] = (FORMAT_L_MASK0 >>> 8) & 1;
  modules[8][8] = (FORMAT_L_MASK0 >>> 7) & 1;
  modules[7][8] = (FORMAT_L_MASK0 >>> 6) & 1;
  for (let i = 9; i < 15; i++) modules[14 - i][8] = (FORMAT_L_MASK0 >>> (14 - i)) & 1;

  for (let i = 0; i < 8; i++) modules[size - 1 - i][8] = (FORMAT_L_MASK0 >>> (14 - i)) & 1;
  for (let i = 8; i < 15; i++) modules[8][size - 15 + i] = (FORMAT_L_MASK0 >>> (14 - i)) & 1;

  return modules;
}

export function renderQrSvg(text, { sizePx = 148, margin = 3, fg = '#090c12', bg = '#ffffff' } = {}) {
  const matrix = buildQrMatrix(text);
  const count = matrix.length;
  const viewSize = count + margin * 2;
  let pathData = '';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (matrix[r][c]) {
        pathData += `M${c + margin},${r + margin}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="Código QR de Control Remoto"><rect width="${viewSize}" height="${viewSize}" fill="${bg}" rx="1.2"/><path d="${pathData}" fill="${fg}"/></svg>`;
}
