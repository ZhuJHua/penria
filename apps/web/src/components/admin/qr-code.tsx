// QR Byte mode, EC level M. Each row gives data codewords, block count and parity bytes per block.
const QR_SPECS = [
  [16, 1, 10],
  [28, 1, 16],
  [44, 1, 26],
  [64, 2, 18],
  [86, 2, 24],
  [108, 4, 16],
  [124, 4, 18],
  [154, 4, 22],
  [182, 5, 22],
  [216, 5, 26],
  [254, 5, 30],
  [290, 8, 22],
  [334, 9, 22],
  [365, 9, 24],
  [415, 10, 24],
  [453, 10, 28],
  [507, 11, 28],
  [563, 13, 26],
  [627, 14, 26],
  [669, 16, 26],
  [714, 17, 26],
  [782, 17, 28],
  [860, 18, 28],
  [914, 20, 28],
  [1000, 21, 28],
  [1062, 23, 28],
  [1128, 25, 28],
  [1193, 26, 28],
  [1267, 28, 28],
  [1373, 29, 28],
  [1455, 31, 28],
  [1541, 33, 28],
  [1631, 35, 28],
  [1725, 37, 28],
  [1812, 38, 28],
  [1914, 40, 28],
  [1992, 43, 28],
  [2102, 45, 28],
  [2216, 47, 28],
  [2334, 49, 28],
] as const;

function alignmentCenters(version: number, size: number) {
  if (version === 1) return [];
  const gaps = Math.floor(version / 7) + 1;
  // Version 32 has an exceptional spacing in the QR alignment table.
  const step = version === 32 ? 26 : Math.ceil((size - 13) / (2 * gaps)) * 2;
  return [6, ...Array.from({ length: gaps }, (_, i) => size - 7 - i * step)];
}

// GF(256) arithmetic with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d).
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
}

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, gen: Uint8Array): Uint8Array {
  const ecLen = gen.length - 1;
  const rem = new Uint8Array(ecLen);
  for (const byte of data) {
    const factor = byte ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      rem[j] = rem[j]! ^ gfMul(gen[j + 1]!, factor);
    }
  }
  return rem;
}

function buildCodewords(bytes: Uint8Array, version: number): Uint8Array {
  const [dataCapacity, blockCount, ecPerBlock] = QR_SPECS[version - 1]!;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = dataCapacity * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(dataCapacity);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i * 8 + j]!;
    dataBytes[i] = byte;
  }
  for (let i = bits.length / 8, pad = 0; i < dataCapacity; i++, pad++) {
    dataBytes[i] = pad % 2 === 0 ? 0xec : 0x11;
  }

  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  const generator = rsGenerator(ecPerBlock);
  const shortLength = Math.floor(dataCapacity / blockCount);
  const shortCount = blockCount - (dataCapacity % blockCount);
  for (let i = 0; i < blockCount; i++) {
    const length = shortLength + (i < shortCount ? 0 : 1);
    const slice = dataBytes.subarray(offset, offset + length);
    offset += length;
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, generator));
  }

  const out = new Uint8Array(dataCapacity + blockCount * ecPerBlock);
  let pos = 0;
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) out[pos++] = block[i]!;
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const block of ecBlocks) out[pos++] = block[i]!;
  }
  return out;
}

function bchFormatBits(mask: number): number {
  const data = (0b00 << 3) | mask; // EC Level M = 00
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

export function encodeQrMatrix(text: string): { size: number; modules: Uint8Array } | null {
  const bytes = new TextEncoder().encode(text);
  const version =
    QR_SPECS.findIndex(([capacity], index) => bytes.length + (index < 9 ? 2 : 3) <= capacity) + 1;
  if (!version) return null;

  const n = 17 + 4 * version;
  const fixed = new Uint8Array(n * n);
  const base = new Uint8Array(n * n);
  const setFixed = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    fixed[r * n + c] = 1;
    base[r * n + c] = dark ? 1 : 0;
  };

  for (const [fr, fc] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ] as const) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inFinder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inFinder &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(fr + dr, fc + dc, dark);
      }
    }
  }

  for (let i = 8; i < n - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }

  // Alignment patterns share timing modules. Only the three finder corners are excluded.
  const centers = alignmentCenters(version, n);
  for (const ar of centers) {
    for (const ac of centers) {
      if ((ar === 6 && (ac === 6 || ac === n - 7)) || (ac === 6 && ar === n - 7)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFixed(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  for (let i = 0; i <= 8; i++) {
    if (!fixed[8 * n + i]) setFixed(8, i, false);
    if (!fixed[i * n + 8]) setFixed(i, 8, false);
  }
  for (let i = n - 8; i < n; i++) {
    setFixed(8, i, false);
    setFixed(i, 8, false);
  }
  setFixed(n - 8, 8, true);

  if (version >= 7) {
    const vBits = bchVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = Boolean((vBits >>> i) & 1);
      const a = Math.floor(i / 3);
      const b = n - 11 + (i % 3);
      setFixed(a, b, dark);
      setFixed(b, a, dark);
    }
  }

  const codewords = buildCodewords(bytes, version);
  let bitIdx = 0;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = right - dc;
        if (fixed[r * n + c]) continue;
        const cwIdx = bitIdx >>> 3;
        const dark =
          cwIdx < codewords.length
            ? Boolean((codewords[cwIdx]! >>> (7 - (bitIdx & 7))) & 1)
            : false;
        base[r * n + c] = dark ? 1 : 0;
        bitIdx++;
      }
    }
    upward = !upward;
  }

  let bestModules = base;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(base);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!fixed[r * n + c] && maskBit(mask, r, c)) {
          candidate[r * n + c] = candidate[r * n + c]! ^ 1;
        }
      }
    }
    const fBits = bchFormatBits(mask);
    for (let i = 0; i <= 5; i++) candidate[8 * n + i] = (fBits >>> (14 - i)) & 1;
    candidate[8 * n + 7] = (fBits >>> 8) & 1;
    candidate[8 * n + 8] = (fBits >>> 7) & 1;
    candidate[7 * n + 8] = (fBits >>> 6) & 1;
    for (let i = 9; i < 15; i++) candidate[(14 - i) * n + 8] = (fBits >>> (14 - i)) & 1;
    for (let i = 0; i < 8; i++) candidate[8 * n + (n - 1 - i)] = (fBits >>> i) & 1;
    for (let i = 8; i < 15; i++) candidate[(n - 15 + i) * n + 8] = (fBits >>> i) & 1;

    let penalty = 0;
    for (let r = 0; r < n; r++) {
      let run = 1;
      for (let c = 1; c < n; c++) {
        if (candidate[r * n + c] === candidate[r * n + c - 1]) {
          run++;
          if (run === 5) penalty += 3;
          else if (run > 5) penalty += 1;
        } else {
          run = 1;
        }
      }
    }
    for (let c = 0; c < n; c++) {
      let run = 1;
      for (let r = 1; r < n; r++) {
        if (candidate[r * n + c] === candidate[(r - 1) * n + c]) {
          run++;
          if (run === 5) penalty += 3;
          else if (run > 5) penalty += 1;
        } else {
          run = 1;
        }
      }
    }
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = candidate[r * n + c];
        if (
          v === candidate[r * n + c + 1] &&
          v === candidate[(r + 1) * n + c] &&
          v === candidate[(r + 1) * n + c + 1]
        ) {
          penalty += 3;
        }
      }
    }
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestModules = candidate;
    }
  }

  return { size: n, modules: bestModules };
}

interface QrCodeSvgProps {
  value: string;
  label: string;
}

export function QrCodeSvg({ value, label }: QrCodeSvgProps) {
  const encoded = encodeQrMatrix(value);
  if (!encoded) return null;
  const { size, modules } = encoded;
  const quiet = 4;
  const total = size + quiet * 2;
  const paths: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c]) {
        paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  return (
    <div className="qr-box">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${total} ${total}`}
        width="152"
        height="152"
        shapeRendering="crispEdges"
      >
        <rect width={total} height={total} fill="#ffffff" />
        <path d={paths.join("")} fill="#191917" />
      </svg>
    </div>
  );
}
