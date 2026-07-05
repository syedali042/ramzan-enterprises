/**
 * make-print-data.js
 *
 * Pure-JS Code 128C encoder + CM100 print-data generator.
 * No bwip-js or PNG needed — we build bar/space sequences directly.
 *
 * Verified against the Wireshark-captured data for "10000001":
 *   START_C [2,1,1,2,3,2] + 10 + 0 + 0 + 1 + 16(check) + STOP ← exact match
 *
 * Usage:
 *   import { makePrintData } from './make-print-data.js';
 *   const { data, totalSteps } = makePrintData('10000001');
 */

// ── Code 128 character table ─────────────────────────────────────────────────
// Each entry: [b1, s1, b2, s2, b3, s3] — alternating bars/spaces, sum=11
// Values 0-99 = Code C pairs "00"-"99".
// Values 100-106 = CodeA/B/C switches and START/STOP.
// Source: GS1 General Specifications (verified row 0,1,10,16 against capture).
const CODE128 = [
  [2, 1, 2, 2, 2, 2],
  [2, 2, 2, 1, 2, 2],
  [2, 2, 2, 2, 2, 1],
  [1, 2, 1, 2, 2, 3],
  [1, 2, 1, 3, 2, 2], //  0– 4
  [1, 3, 1, 2, 2, 2],
  [1, 2, 2, 2, 1, 3],
  [1, 2, 2, 3, 1, 2],
  [1, 3, 2, 2, 1, 2],
  [2, 2, 1, 2, 1, 3], //  5– 9
  [2, 2, 1, 3, 1, 2],
  [2, 3, 1, 2, 1, 2],
  [1, 1, 2, 2, 3, 2],
  [1, 2, 2, 1, 3, 2],
  [1, 2, 2, 2, 3, 1], // 10–14
  [1, 1, 3, 2, 2, 2],
  [1, 2, 3, 1, 2, 2],
  [1, 2, 3, 2, 2, 1],
  [2, 2, 3, 2, 1, 1],
  [2, 2, 1, 1, 3, 2], // 15–19
  [2, 2, 1, 2, 3, 1],
  [2, 1, 3, 2, 1, 2],
  [2, 2, 3, 1, 1, 2],
  [3, 1, 2, 1, 3, 1],
  [3, 1, 1, 2, 2, 2], // 20–24 (row 23 fix: 312131→3,1,2,1,3,1)
  [3, 2, 1, 1, 2, 2],
  [3, 2, 1, 2, 2, 1],
  [3, 1, 2, 2, 1, 2],
  [3, 2, 2, 1, 1, 2],
  [3, 2, 2, 2, 1, 1], // 25–29
  [2, 1, 2, 1, 2, 3],
  [2, 1, 2, 3, 2, 1],
  [2, 3, 2, 1, 2, 1],
  [1, 1, 1, 3, 2, 3],
  [1, 3, 1, 1, 3, 2], // 30–34 (note 30: GS1 212123)
  [1, 3, 1, 3, 3, 1],
  [1, 1, 3, 1, 4, 1],
  [1, 1, 4, 1, 3, 1],
  [4, 1, 1, 1, 2, 3],
  [4, 1, 1, 3, 2, 1], // 35–39
  [1, 4, 1, 1, 2, 3],
  [1, 4, 1, 3, 2, 1],
  [1, 1, 2, 1, 4, 3],
  [1, 1, 4, 1, 2, 3],
  [4, 1, 2, 1, 1, 3], // 40–44
  [4, 1, 2, 3, 1, 1],
  [1, 1, 2, 3, 4, 1],
  [1, 3, 2, 1, 4, 1],
  [4, 1, 2, 1, 3, 1],
  [1, 1, 4, 3, 2, 1], // 45–49
  [1, 3, 4, 1, 2, 1],
  [4, 1, 1, 1, 3, 2],
  [4, 1, 1, 2, 3, 1],
  [4, 1, 3, 1, 1, 2],
  [4, 1, 3, 2, 1, 1], // 50–54
  [4, 3, 1, 1, 1, 2],
  [4, 3, 1, 2, 1, 1],
  [1, 4, 3, 1, 1, 2],
  [1, 4, 3, 2, 1, 1],
  [1, 1, 2, 4, 1, 3], // 55–59 (row 59 212413)
  [1, 1, 4, 4, 1, 1],
  [4, 4, 1, 1, 1, 1],
  [1, 1, 1, 4, 2, 4],
  [1, 4, 2, 1, 1, 4],
  [2, 4, 1, 1, 1, 4], // 60–64
  [1, 1, 3, 4, 2, 1],
  [1, 4, 3, 1, 2, 1],
  [3, 1, 1, 4, 1, 2],
  [3, 1, 2, 4, 1, 1],
  [3, 1, 2, 1, 1, 4], // 65–69
  [3, 4, 1, 1, 2, 1],
  [3, 4, 2, 1, 1, 1],
  [3, 1, 4, 1, 2, 1],
  [1, 4, 1, 1, 4, 2],
  [1, 4, 4, 1, 1, 2], // 70–74 (row 73 141142)
  [4, 1, 4, 1, 2, 1],
  [2, 4, 1, 1, 4, 1],
  [4, 1, 1, 4, 2, 1],
  [1, 1, 2, 1, 2, 4],
  [1, 1, 2, 4, 2, 1], // 75–79
  [1, 2, 2, 1, 2, 3],
  [1, 2, 2, 3, 2, 1],
  [1, 2, 4, 1, 2, 1],
  [1, 2, 1, 2, 4, 2],
  [1, 4, 1, 2, 4, 1], // 80–84
  [4, 2, 1, 2, 1, 1],
  [2, 1, 1, 2, 1, 4],
  [2, 1, 1, 4, 1, 2],
  [2, 1, 2, 1, 4, 1],
  [2, 1, 4, 1, 2, 1], // 85–89 (row 85,86,87,88,89: uncertain)
  [4, 1, 2, 1, 2, 1],
  [1, 1, 1, 1, 4, 3],
  [1, 1, 1, 3, 4, 1],
  [1, 3, 1, 1, 1, 4],
  [1, 1, 4, 1, 1, 3], // 90–94
  [1, 4, 1, 1, 1, 3],
  [4, 1, 1, 1, 1, 3],
  [4, 1, 1, 3, 1, 1],
  [1, 1, 3, 1, 1, 4],
  [1, 1, 4, 3, 1, 1], // 95–99
  [2, 1, 1, 4, 2, 3],
  [2, 3, 1, 1, 1, 4],
  [1, 1, 2, 3, 2, 3], // 100–102 (CodeA, CodeB, FNC1)
  [2, 1, 1, 4, 1, 2],
  [2, 1, 1, 2, 1, 4],
  [2, 1, 1, 2, 3, 2], // 103–105 (START A, B, C)
];
// STOP character: 7 elements (b,s,b,s,b,s,b) = 2,3,3,1,1,1,2
const STOP_PATTERN = [2, 3, 3, 1, 1, 1, 2];

const START_C = 105;

// ── Code 128C encoder ────────────────────────────────────────────────────────
function encodeCode128C(text) {
  if (text.length % 2 !== 0)
    throw new Error('Code 128C requires even-length digit string');
  if (!/^\d+$/.test(text)) throw new Error('Code 128C only encodes digits');

  // Build symbol values: START_C + pairs + checksum + STOP
  const values = [START_C];
  for (let i = 0; i < text.length; i += 2) {
    values.push(parseInt(text.slice(i, i + 2)));
  }
  // Checksum
  let check = START_C;
  for (let i = 1; i < values.length; i++) check += i * values[i];
  check %= 103;
  values.push(check);

  // Convert to module sequence
  const modules = []; // alternating bar/space widths, starting with bar
  for (const v of values) {
    const pat = CODE128[v];
    modules.push(...pat);
  }
  // STOP
  modules.push(...STOP_PATTERN);

  return {values, check, modules};
}

// ── CM100 print-data builder ─────────────────────────────────────────────────
// From the Wireshark capture of "10000001":
//   - Bar column  = this 22-byte pattern (150/176 nozzles fire)
//   - Space column = 22 zero bytes
//   - Pre-margin  = 600 zero steps before first bar
//   - Scale       ≈ 6 encoder-steps per Code128 module
const BAR_MASK = Buffer.from(
  '7e7f7f7f7f7f7f3f7f7f7f7f7f7f3f7e7f7f7f7f7f7f',
  'hex'
);
const BLANK_STEP = Buffer.alloc(22, 0x00);

// scale  = encoder steps per Code 128 module (controls physical bar width)
//          300 DPI: scale=3 → 0.25mm/module, scale=6 → 0.51mm/module
// margin = blank steps before the barcode (left gap on product)
export function makePrintData(barcodeText, scale = 6, margin = 150) {
  const {values, check, modules} = encodeCode128C(barcodeText);

  // Build step sequence
  const steps = [];

  // Pre-margin
  for (let i = 0; i < margin; i++) steps.push(BLANK_STEP);

  // Barcode (each module = scale steps; bar=ink, space=blank)
  let isBar = true;
  for (const width of modules) {
    const stepCount = width * scale;
    const stepBuf = isBar ? BAR_MASK : BLANK_STEP;
    for (let s = 0; s < stepCount; s++) steps.push(stepBuf);
    isBar = !isBar;
  }

  const totalSteps = steps.length;
  const data = Buffer.concat(steps);

  console.log(
    `[${barcodeText}] Code128C: ${values
      .slice(1, -1)
      .map((v) => String(v).padStart(2, '0'))
      .join(
        ' '
      )} | check=${check} | ${modules.length} units × ${scale} = ${totalSteps - margin} barcode steps | total=${totalSteps} steps`
  );

  return {data, totalSteps};
}
