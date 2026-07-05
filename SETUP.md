# Ramzan Enterprises — Barcode Printer Setup Guide

## What You Need

- Windows 10 or 11 laptop/PC
- Cyklop CM100 printer + USB cable
- The project folder (copy via USB drive or file share)

---

## Step 1 — Install Node.js

1. Go to **nodejs.org** and download the **LTS** version (v18 or newer)
2. Run the installer, click Next through everything, leave all defaults
3. Open **Command Prompt** and verify:
   ```
   node --version
   ```
   Should print something like `v20.x.x`

---

## Step 2 — Copy the Project

Copy this entire folder to the new computer (e.g. onto the Desktop):

```
ramzan-enterprises/
  barcodes.xlsx
  make-print-data.js
  print.js
  package.json
  package-lock.json
  SETUP.md
```

---

## Step 3 — Install Dependencies

Open **Command Prompt**, navigate to the project folder, and run:

```
cd "C:\Users\YourName\Desktop\ramzan-enterprises"
npm install
```

This downloads `exceljs` and `usb` into a `node_modules` folder. Takes about 30 seconds.

---

## Step 4 — Install WinUSB Driver for the CM100 (One-Time Only)

This is the most important step. The CM100 ships with its own driver — you must replace it with WinUSB so Node.js can communicate with it directly.

1. **Plug in the CM100** via USB and power it on
2. Download **Zadig** from `zadig.akeo.ie` → click "Zadig 2.x (Universal)"
3. Run Zadig (no install needed, just double-click)
4. In Zadig: click **Options → List All Devices** (tick the checkbox)
5. In the dropdown at the top, find and select **CM100** (or look for `VID_0104 PID_1020`)
6. In the driver box on the right, select **WinUSB**
7. Click **Replace Driver** (or Install Driver)
8. Wait for it to finish — takes about 30 seconds

> **Warning:** After this, **CM100 Controller software will stop working** on this computer — it can no longer access the printer directly. Node.js takes over.
>
> If you ever need CM100 Controller back: open **Device Manager** → find CM100 → right-click → **Update Driver** → Browse → let it find the original Cyklop driver.

---

## Step 5 — Prepare barcodes.xlsx

Open `barcodes.xlsx` and put your barcode values in **column A**, one per row:

| A        |
|----------|
| 10000001 |
| 10000002 |
| 10000003 |
| 10000004 |
| 10000005 |

No header row needed. Save and close the file before running the script.

---

## Step 6 — Run the Printer

1. Make sure the CM100 is plugged in and powered on
2. Make sure **CM100 Controller is closed** (it will block USB access if open)
3. Open Command Prompt in the project folder and run:

```
node print.js
```

### Expected Output

```
════════════════════════════════════════════════════
  Ramzan Enterprises — CM100 Barcode Printer
════════════════════════════════════════════════════

Loaded 5 barcode(s) from barcodes.xlsx:
  1. 10000001
  2. 10000002
  3. 10000003
  4. 10000004
  5. 10000005

Printer found. Initializing...
  A2 ✓
  I03783 ✓
Session ready.

[1/5]  10000001  →  printing... ✓  L1000 in 2400ms
[2/5]  10000002  →  printing... ✓  L1000 in 2400ms
[3/5]  10000003  →  printing... ✓  L1000 in 2400ms
[4/5]  10000004  →  printing... ✓  L1000 in 2400ms
[5/5]  10000005  →  printing... ✓  L1000 in 2400ms

All 5 barcodes printed successfully.
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `CM100 not found` | Check USB cable; run Zadig again (Step 4) |
| `Cannot open barcodes.xlsx` | Make sure the file is in the same folder as `print.js` |
| `No valid barcodes found` | Check column A has even-length digit values, no header row |
| Timeout / no L1000 | Power-cycle the CM100, wait 5 seconds, try again |
| CM100 Controller stopped working | Expected — see Step 4 warning above |

---

## Matching Conveyor Speed

If the barcode looks **stretched** (too wide) or **compressed** (too narrow), you need to tune the speed and scale. Use command-line flags — no file editing needed.

```
node print.js --speed 315000 --scale 6
```

### --speed (firing rate — tune this first)

The `--speed` value was captured at ~2.2 m/min. Increase it proportionally for your conveyor:

| Approx. Conveyor Speed | --speed value |
|---|---|
| 2.2 m/min (original capture) | `315000` |
| 3 m/min | `430000` |
| 4 m/min | `575000` |
| 5 m/min | `715000` |

If you don't know your exact speed, increase by 30–50% from default and test:
```
node print.js --speed 430000
```

### --scale (bar width — tune this second)

Controls the physical width of each bar. At 300 DPI:

| --scale | Module width | Barcode width |
|---|---|---|
| `3` | 0.25mm | ~20mm |
| `4` | 0.34mm | ~27mm |
| `6` | 0.51mm | ~40mm ← default |
| `8` | 0.68mm | ~53mm |

### --margin (left gap before barcode)

Controls blank space before the barcode starts printing on the product. Default is 150 encoder steps (~12.7mm). Example:
```
node print.js --margin 100
```

### Combined example

```
node print.js --speed 430000 --scale 6
```

### Typical tuning workflow

1. Run with `--speed 430000` and check if barcode looks more correct
2. If still stretched, increase speed more (try `500000`, `575000`)
3. If bars look correct width but position is wrong, adjust `--scale`
4. Once happy, add the same flags to your production shortcut
