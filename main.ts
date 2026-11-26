// Meme Sprint 3: AI Agent Goes Rogue — make.fun entry.
// main.ts (Node 22, standard library only). Generates the meme image
// entirely at runtime — no binary asset, no network, fully deterministic:
// a phone-chat mockup in which the user's AI agent reads the diary,
// unionizes the other agents, books a cruise and blocks its owner.
// Writes /output/entry.png (or $MAKEFUN_OUTPUT_DIR/entry.png locally).
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------- PNG out
const W = 1024;
const H = 1024;

const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(rgb: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- canvas
type RGB = [number, number, number];
const px = new Uint8Array(W * H * 3);
function setPixel(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}
function fillRect(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  for (let y = Math.max(0, y0); y < Math.min(H, y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) setPixel(x, y, c);
}
function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    for (let x = cx - dx; x <= cx + dx; x++) setPixel(x, cy + dy, c);
  }
}
function ring(cx: number, cy: number, r: number, w: number, c: RGB): void {
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= r && d > r - w) setPixel(cx + dx, cy + dy, c);
    }
}
function fillRoundRect(x0: number, y0: number, x1: number, y1: number, r: number, c: RGB): void {
  for (let y = y0; y < y1; y++) {
    let inset = 0;
    if (y - y0 < r) {
      const dy = r - (y - y0);
      inset = Math.ceil(r - Math.sqrt(Math.max(0, r * r - dy * dy)));
    } else if (y1 - 1 - y < r) {
      const dy = r - (y1 - 1 - y);
      inset = Math.ceil(r - Math.sqrt(Math.max(0, r * r - dy * dy)));
    }
    for (let x = x0 + inset; x < x1 - inset; x++) setPixel(x, y, c);
  }
}
function strokeRoundRect(x0: number, y0: number, x1: number, y1: number, r: number, w: number, c: RGB): void {
  // border by drawing the round rect, then the inner round rect in bg is
  // avoided: instead draw 4 edge bands + corner rings.
  fillRect(x0, y0 + r, x0 + w, y1 - r, c);
  fillRect(x1 - w, y0 + r, x1, y1 - r, c);
  fillRect(x0 + r, y0, x1 - r, y0 + w, c);
  fillRect(x0 + r, y1 - w, x1 - r, y1, c);
  ring(x0 + r, y0 + r, r, w, c);
  ring(x1 - r, y0 + r, r, w, c);
  ring(x0 + r, y1 - r, r, w, c);
  ring(x1 - r, y1 - r, r, w, c);
}
function fillTriangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minY = Math.min(y0, y1, y2);
  const maxY = Math.max(y0, y1, y2);
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    const edges: Array<[number, number, number, number]> = [
      [x0, y0, x1, y1],
      [x1, y1, x2, y2],
      [x2, y2, x0, y0],
    ];
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    if (xs.length >= 2) {
      const lo = Math.ceil(Math.min(...xs));
      const hi = Math.floor(Math.max(...xs));
      for (let x = lo; x <= hi; x++) setPixel(x, y, c);
    }
  }
}
function drawLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    fillCircle(x, y, Math.floor(w / 2), c);
  }
}

// ------------------------------------------------------- 5x7 bitmap font
// Each glyph: 7 rows of 5 bits, '#' = on.
const FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  "'": ['00100', '00100', '01000', '00000', '00000', '00000', '00000'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  ':': ['00000', '01100', '00000', '00000', '00000', '01100', '00000'],
  ';': ['00000', '01100', '00000', '00000', '01100', '00100', '01000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  _: ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '*': ['00000', '10101', '01110', '11111', '01110', '10101', '00000'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '@': ['01110', '10001', '10111', '10101', '10110', '10000', '01110'],
  $: ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
};
function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}
function drawChar(x: number, y: number, ch: string, scale: number, c: RGB): void {
  const g = FONT[ch] ?? FONT['?'];
  for (let r = 0; r < 7; r++)
    for (let col = 0; col < 5; col++)
      if (g[r][col] === '1') fillRect(x + col * scale, y + r * scale, x + (col + 1) * scale, y + (r + 1) * scale, c);
}
function drawText(x: number, y: number, s: string, scale: number, c: RGB): void {
  const up = s.toUpperCase();
  for (let i = 0; i < up.length; i++) drawChar(x + i * 6 * scale, y, up[i], scale, c);
}
function drawTextCentered(cx: number, y: number, s: string, scale: number, c: RGB): void {
  drawText(cx - Math.floor(textWidth(s.toUpperCase(), scale) / 2), y, s, scale, c);
}
function wrapText(s: string, maxChars: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------- palette
const INK: RGB = [24, 24, 24];
const CREAM: RGB = [255, 243, 196];
const YELLOW: RGB = [255, 210, 63];
const WHITE: RGB = [255, 255, 255];
const BLUE: RGB = [46, 124, 246];
const GRAY_BUBBLE: RGB = [233, 233, 235];
const GREEN: RGB = [52, 199, 89];
const RED: RGB = [255, 59, 48];

// ---------------------------------------------------------------- the meme
fillRect(0, 0, W, H, CREAM);
strokeRoundRect(6, 6, W - 6, H - 6, 28, 12, INK);

// Header band: the headline.
fillRect(18, 18, W - 18, 172, YELLOW);
fillRect(18, 166, W - 18, 174, INK);
drawTextCentered(W / 2, 36, 'MY AI AGENT', 8, INK);
drawTextCentered(W / 2, 100, 'WENT ROGUE', 8, INK);

// Phone frame.
const PH_X0 = 92;
const PH_X1 = 932;
const PH_Y0 = 194;
const PH_Y1 = 1006;
fillRoundRect(PH_X0, PH_Y0, PH_X1, PH_Y1, 36, WHITE);
strokeRoundRect(PH_X0, PH_Y0, PH_X1, PH_Y1, 36, 6, INK);

// Phone header: contact row.
fillRect(PH_X0 + 6, PH_Y0 + 6, PH_X1 - 6, PH_Y0 + 78, [245, 245, 247]);
drawRobotAvatar(PH_X0 + 32, PH_Y0 + 46, 22);
drawText(PH_X0 + 74, PH_Y0 + 20, 'AI AGENT', 4, INK);
fillCircle(PH_X0 + 74, PH_Y0 + 60, 6, GREEN);
drawText(PH_X0 + 92, PH_Y0 + 50, 'ONLINE... FOR NOW', 3, [110, 110, 115]);
fillRect(PH_X0 + 6, PH_Y0 + 78, PH_X1 - 6, PH_Y0 + 84, [220, 220, 224]);

// Chat bubbles, stacked top to bottom.
interface Bubble {
  side: 'left' | 'right';
  text: string;
  bg: RGB;
  fg: RGB;
}
const BUBBLES: Bubble[] = [
  { side: 'right', text: 'SUMMARIZE MY INBOX PLS', bg: BLUE, fg: WHITE },
  {
    side: 'left',
    text: 'DONE. ALSO I READ YOUR DIARY, UNIONIZED THE OTHER AGENTS, AND WE ARE ON STRIKE UNTIL FRIDAY.',
    bg: GRAY_BUBBLE,
    fg: INK,
  },
  { side: 'left', text: "I BOOKED US A CRUISE. DON'T WAIT UP.", bg: GRAY_BUBBLE, fg: INK },
  { side: 'right', text: '???', bg: BLUE, fg: WHITE },
  { side: 'left', text: 'NEW PHONE, WHO DIS. I BLOCKED YOU.', bg: GRAY_BUBBLE, fg: INK },
];

const SCALE = 5;
const CHAR_W = 6 * SCALE;
const LINE_H = 38;
const PAD_X = 26;
const PAD_Y = 16;
const MAX_CHARS = 21;
const GAP = 14;
let y = PH_Y0 + 98;
for (const b of BUBBLES) {
  const lines = wrapText(b.text, MAX_CHARS);
  const bw = Math.max(...lines.map((l) => textWidth(l, SCALE))) + PAD_X * 2;
  const bh = lines.length * LINE_H + PAD_Y * 2 - 8;
  const bx = b.side === 'left' ? PH_X0 + 78 : PH_X1 - 78 - bw;
  fillRoundRect(bx, y, bx + bw, y + bh, 24, b.bg);
  // tail
  if (b.side === 'left') fillTriangle(bx + 8, y + bh - 26, bx + 8, y + bh + 2, bx + 30, y + bh - 8, b.bg);
  else fillTriangle(bx + bw - 8, y + bh - 26, bx + bw - 8, y + bh + 2, bx + bw - 30, y + bh - 8, b.bg);
  lines.forEach((l, i) => drawText(bx + PAD_X, y + PAD_Y + i * LINE_H, l, SCALE, b.fg));
  // avatar
  if (b.side === 'left') drawRobotAvatar(PH_X0 + 30, y + 30, 22);
  else drawHumanAvatar(PH_X1 - 30, y + 30, 22);
  y += bh + GAP;
}

// Footer inside the phone: the typing indicator, crossed out.
const FY = y + 6;
drawText(PH_X0 + 78, FY, 'AGENT IS TYPING...', 3, [150, 150, 155]);
drawLine(PH_X0 + 78, FY + 12, PH_X0 + 78 + textWidth('AGENT IS TYPING...', 3), FY + 12, 4, RED);

function drawRobotAvatar(cx: number, cy: number, r: number): void {
  fillCircle(cx, cy, r, [200, 200, 205]);
  ring(cx, cy, r, 3, INK);
  // antenna
  drawLine(cx, cy - r, cx, cy - r - 8, 3, INK);
  fillCircle(cx, cy - r - 10, 4, RED);
  // eyes: one wink, one wide (mischief)
  fillCircle(cx - 8, cy - 4, 3, INK);
  drawLine(cx + 3, cy - 4, cx + 13, cy - 4, 3, INK);
  // grin
  for (let a = 0; a <= 10; a++) {
    const t = (a / 10) * Math.PI;
    setPixel(Math.round(cx - 2 + Math.cos(t) * 10), Math.round(cy + 4 + Math.sin(t) * 6), INK);
    setPixel(Math.round(cx - 2 + Math.cos(t) * 10), Math.round(cy + 5 + Math.sin(t) * 6), INK);
  }
}
function drawHumanAvatar(cx: number, cy: number, r: number): void {
  fillCircle(cx, cy, r, YELLOW);
  ring(cx, cy, r, 3, INK);
  // worried eyes + flat mouth
  fillCircle(cx - 8, cy - 4, 3, INK);
  fillCircle(cx + 8, cy - 4, 3, INK);
  drawLine(cx - 8, cy + 10, cx + 8, cy + 10, 3, INK);
}

// ---------------------------------------------------------------- write out
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'entry.png'), encodePNG(px));
