/**
 * print.js  — Ramzan Enterprises — CM100 Barcode Printer
 *
 * Reads barcodes.xlsx (column A, Sheet1), prints each as Code 128C
 * on the Cyklop CM100 via direct USB/WinUSB.
 *
 * Protocol verified against Wireshark capture:
 *   - 22 bytes/step × 1074 steps = 23628 bytes per job
 *   - Bar column  = 7e7f7f7f7f7f7f3f7f7f7f7f7f7f3f7e7f7f7f7f7f7f
 *   - Space column = 22 × 0x00
 *   - Pre-margin   = 600 zero steps before first bar
 *   - Checksum verified for "10000001" → check=16 ✓
 *
 * Run: node print.js
 */

import ExcelJS from 'exceljs';
import {findByIds} from 'usb';
import {makePrintData} from './make-print-data.js';

// ── CLI arguments ────────────────────────────────────────────────────────────
// --scale N   encoder steps per Code 128 module  (default 6; try 3–8)
// --speed N   6-digit speed field in CONFIG       (default 315000; increase for faster conveyors)
// --manual    5-second countdown before each print
const getArg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const PRINT_SCALE  = parseInt(getArg('scale',  '6'),      10);
const PRINT_SPEED  = getArg('speed',  '315000').padStart(6, '0').slice(-6);
const PRINT_MARGIN = parseInt(getArg('margin', '150'),    10);

// ── Fixed CM100 commands (from Wireshark capture) ────────────────────────────
const CMD_STATUS = Buffer.from('318d00', 'hex');
// CONFIG payload (ASCII): 000000100015[SPEED]118000390003900039370000000000000039
// The 6-digit [SPEED] field controls firing rate — default 315000 (~2.2 m/min)
// Increase proportionally for faster conveyors, e.g. 3 m/min → ~430000
const _cfgAscii =
  '000000100015' + PRINT_SPEED + '118000390003900039370000000000000039';
const CMD_CONFIG = Buffer.from(
  '3188' + Buffer.from(_cfgAscii).toString('hex') + '00',
  'hex'
);
const CMD_POLL = Buffer.from('31ff00', 'hex');
const CMD_START = Buffer.from('31803100', 'hex');
const CMD_COUNT = Buffer.from('318430303030303030303100', 'hex');
const CMD_STOP = Buffer.from('31803000', 'hex');
const CMD_CLRCNT = Buffer.from('318c30303030303030303000', 'hex');

const makePrintCmd = (steps) =>
  Buffer.from(
    '3187' + Buffer.from(String(steps).padStart(6, '0')).toString('hex') + '00',
    'hex'
  );

// ── Read barcodes from Excel ─────────────────────────────────────────────────
async function readBarcodes() {
  const wb = new ExcelJS.Workbook();
  const filepath = 'barcodes.xlsx';
  try {
    await wb.xlsx.readFile(filepath);
  } catch {
    console.error(`Cannot open ${filepath} — make sure the file exists.`);
    process.exit(1);
  }
  const ws = wb.getWorksheet(1);
  if (!ws) {
    console.error('Sheet 1 not found in barcodes.xlsx');
    process.exit(1);
  }

  const barcodes = [];
  ws.eachRow((row) => {
    const raw = row.getCell(1).value;
    if (raw === null || raw === undefined) return;
    // Handle numeric cells (Excel stores "10000001" as number)
    const val = String(typeof raw === 'number' ? Math.round(raw) : raw).trim();
    if (/^\d+$/.test(val) && val.length >= 2 && val.length % 2 === 0) {
      barcodes.push(val);
    }
  });
  return barcodes;
}

// ── USB printer class ────────────────────────────────────────────────────────
class CM100 {
  open() {
    const dev = findByIds(0x0104, 0x1020);
    if (!dev)
      throw new Error('CM100 not found. Is it powered on and USB connected?');
    dev.open();
    const iface = dev.interface(0);
    iface.claim();
    this._dev = dev;
    this._iface = iface;
    this._epOut = iface.endpoint(0x02);
    this._epIn = iface.endpoint(0x81);
    this._active = true;
    this._queue = [];
    this._notify = null;
    this._startRead();
  }

  _startRead() {
    if (!this._active) return;
    this._epIn.transfer(64, (err, data) => {
      if (!this._active) return;
      if (!err && data?.length > 0) {
        const hex = Buffer.from(data).toString('hex');
        this._queue.push(hex);
        if (this._notify) {
          const f = this._notify;
          this._notify = null;
          f(hex);
        }
      }
      this._startRead();
    });
  }

  send(buf) {
    return new Promise((res, rej) =>
      this._epOut.transfer(buf, (e) => (e ? rej(e) : res()))
    );
  }

  /** Wait until a queued or incoming response matches predFn. */
  waitFor(predFn, ms = 5000) {
    return new Promise((res) => {
      const idx = this._queue.findIndex(predFn);
      if (idx >= 0) {
        this._queue.splice(idx, 1);
        return res(true);
      }

      const t = setTimeout(() => {
        this._notify = null;
        res(false);
      }, ms);
      const onMsg = (hex) => {
        if (predFn(hex)) {
          clearTimeout(t);
          const i = this._queue.indexOf(hex);
          if (i >= 0) this._queue.splice(i, 1);
          res(true);
        } else {
          this._notify = onMsg; // re-arm for next message
        }
      };
      this._notify = onMsg;
    });
  }

  async close() {
    this._active = false;
    await new Promise((r) => setTimeout(r, 300));
    await this.send(CMD_STOP).catch(() => {});
    await this.send(CMD_CLRCNT).catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
    await new Promise((r) => this._iface.release(true, r));
    this._dev.close();
  }
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Printer session init ──────────────────────────────────────────────────────
async function initSession(cm) {
  // Reset any lingering session from a previous run
  await cm.send(CMD_STOP).catch(() => {});
  await cm.send(CMD_CLRCNT).catch(() => {});
  await pause(500);
  cm._queue.length = 0;

  // Init sequence (matches Wireshark capture exactly)
  await cm.send(CMD_STATUS);
  await cm.send(CMD_CONFIG);
  await cm.send(CMD_POLL);
  await cm.send(CMD_START);

  const gotA2 = await cm.waitFor((h) => h.startsWith('41'), 3000);
  console.log(gotA2 ? '  A2 ✓' : '  ⚠  A2 not received — continuing');

  await cm.send(CMD_STATUS);
  const gotInfo = await cm.waitFor((h) => h.startsWith('49'), 3000);
  console.log(gotInfo ? '  I03783 ✓' : '  ⚠  I03783 not received — continuing');

  await cm.send(CMD_COUNT);
  await pause(100);
}

// ── Countdown (only used in manual/test mode) ─────────────────────────────────
async function countdown(sec) {
  for (let i = sec; i >= 1; i--) {
    process.stdout.write(
      `\r  >>> STARTING IN ${i}... position your card now   `
    );
    await pause(1000);
  }
  process.stdout.write(
    '\r  >>> PRINTING NOW — slide card!                    \n'
  );
}

// ── Print one barcode ─────────────────────────────────────────────────────────
async function printBarcode(cm, barcodeText, manual = false) {
  const {data, totalSteps} = makePrintData(barcodeText, PRINT_SCALE, PRINT_MARGIN);

  if (manual) await countdown(5);

  const t0 = Date.now();
  await cm.send(makePrintCmd(totalSteps));
  await cm.send(data);
  await cm.send(CMD_POLL);

  const ok = await cm.waitFor((h) => h.startsWith('4c'), 15000);
  const elapsed = Date.now() - t0;
  return {ok, elapsed};
}

// ── Main ──────────────────────────────────────────────────────────────────────
console.log('═'.repeat(52));
console.log('  Ramzan Enterprises — CM100 Barcode Printer');
console.log('═'.repeat(52) + '\n');

const barcodes = await readBarcodes();
if (!barcodes.length) {
  console.error(
    'No valid barcodes found in barcodes.xlsx (column A, even-length digit strings).'
  );
  process.exit(1);
}

console.log(`Loaded ${barcodes.length} barcode(s) from barcodes.xlsx:`);
barcodes.forEach((b, i) => console.log(`  ${i + 1}. ${b}`));

const cm = new CM100();
cm.open();
console.log('\nPrinter found. Initializing...');
await initSession(cm);
console.log('Session ready.\n');

const MANUAL = process.argv.includes('--manual');
console.log(`Settings: scale=${PRINT_SCALE}  speed=${PRINT_SPEED}  margin=${PRINT_MARGIN}  manual=${MANUAL}`);
if (MANUAL) console.log('Manual mode: 5-second countdown before each print.');
console.log();

const results = [];
for (let i = 0; i < barcodes.length; i++) {
  const bc = barcodes[i];
  console.log(`[${i + 1}/${barcodes.length}]  ${bc}`);

  const {ok, elapsed} = await printBarcode(cm, bc, MANUAL);
  results.push({barcode: bc, ok});

  if (ok) console.log(`  ✓  L1000 in ${elapsed}ms`);
  else console.log(`  ✗  timeout after ${elapsed}ms`);

  if (i < barcodes.length - 1) await pause(MANUAL ? 2000 : 300);
}

await cm.close();

console.log('\n' + '═'.repeat(52));
console.log('Summary:');
results.forEach((r) =>
  console.log(`  ${r.barcode}  ${r.ok ? '✓' : '✗ FAILED'}`)
);
const failed = results.filter((r) => !r.ok).length;
if (failed === 0)
  console.log(`\nAll ${results.length} barcodes printed successfully.`);
else console.log(`\n${failed} barcode(s) failed.`);
process.exit(failed > 0 ? 1 : 0);
