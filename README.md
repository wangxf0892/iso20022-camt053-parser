# ✅ ISO 20022 CAMT.053 / CAMT.054 Parser (Zero-dependency JS/TS)

> 🚀 **Need a ready-to-use web UI with instant Xero, QuickBooks, and Excel export + multi-file merge without installing anything? Try the live version here: https://camt.wangdadi.xyz**

---

A **100% namespace-agnostic** JavaScript / TypeScript parser for ISO 20022 bank statement XML (CAMT.053) and credit notification XML (CAMT.054). Works **completely in the browser or Node.js** with **zero external dependencies**. No network calls, no file uploads, no tracking.

Parses every CAMT version produced by SWIFT-compliant banks — whether your file declares `camt.053.001.02`, `.001.04`, `.001.08`, `.001.10`, or `camt.054.001.01`.

## 🎯 Who needs this?

| You are… | Your pain | This lib gives you |
|-----------|-----------|--------------------|
| An **accountant** importing bank feeds | Xero/QBO don't support native CAMT XML | Clean normalised transactions → pipe to CSV/OFX generators |
| A **bookkeeping app** developer | Your customers drag in random bank XML | Robust parser that just works across 100+ banks |
| A **corporate treasury** team | PostFinance/UBS stopped MT940, switched to CAMT | Batch-merge + auto reconciliation from raw XML |
| A **fintech** | Rabobank, ING, Sparkasse, Deutsche Bank all moved to ISO 20022 | One parser, all European banks |

### ✅ Supported banks (and any other SWIFT-ISO20022 issuer)

🇨🇭 UBS • PostFinance • Credit Suisse • Julius Bär  
🇳🇱 Rabobank • ING • ABN AMRO • SNS Bank  
🇩🇪 Sparkasse • Deutsche Bank • Commerzbank • Santander  
🇫🇷 Crédit Agricole • Société Générale • BNP Paribas  
🇬🇧 Barclays • NatWest • Lloyds • HSBC  
🇪🇸 BBVA • CaixaBank • Santander España  
🇮🇹 UniCredit • Intesa Sanpaolo  
🇦🇹 Erste Bank • Raiffeisen  
🇨🇦 / 🇺🇸 Any cross-border bank sending CAMT.053

## ✨ Features

- **Namespace-agnostic traversal** via `element.localName` — XML can declare `urn:iso:std:iso:20022:tech:xsd:camt.053.001.08` or any other xmlns, the parser doesn't care.
- **Full batch transaction expansion** — European banks (especially Switzerland/Rabobank) pack many `<TxDtls>` inside one `<Ntry>`. With `expandBatches: true` (default), each becomes a separate transaction row.
- **OPBD/PRCD opening + CLBD closing balance extraction** (handles both v02 `<CdOrPrtry>` direct child and v08 `<Tp><CdOrPrtry>` nesting).
- **Auto reconciliation check** — `abs(opening + sum(transactions) - closing) < 0.02` → green `reconciled: true`.
- **Deterministic fitId generation** with multi-file dedup — critical for OFX/QBO import (prevents duplicate transactions on re-import).
- **v02/v08 counterparty extraction** — handles both `<Cdtr><Nm>` (v02) and `<Cdtr><Pty><Nm>` (v08).
- **Sign handling** — `CdtDbtInd` (DBIT → negative, CRDT → positive) + reversal detection (`<RvslInd>true</RvslInd>` flips the sign).
- **QR-Reference / RF Reference merging** — Swiss `Strd > CdtrRefInf > Ref` + European RF numbers merged into remittance description.
- **BIC fallback** — reads v08 `BICFI`, falls back to v02 `BIC`.
- **Zero dependencies** — no npm install needed (only `typescript` as devDep if you want to compile yourself).
- **Works in browser and Node.js** (Node 18+ has `DOMParser` built-in).

## 📦 Install

```bash
npm install iso20022-camt053-parser
# or
pnpm add iso20022-camt053-parser
# or
yarn add iso20022-camt053-parser
```

Or drop `dist/index.esm.js` straight into your HTML:

```html
<script type="module">
  import { parseXmlString } from './dist/index.esm.js'
  // ...
</script>
```

## 🚀 Quick Start

```typescript
import { parseXmlString } from 'iso20022-camt053-parser'
import type { ParseOptions } from 'iso20022-camt053-parser'

const opts: ParseOptions = { expandBatches: true }
const xml = await fs.promises.readFile('statement.xml', 'utf8')
const result = parseXmlString(xml, 'statement.xml', opts)

for (const stmt of result.statements) {
  console.log('Statement:', stmt.statementId)
  console.log('IBAN:    ', stmt.iban, 'BIC:', stmt.bic)
  console.log('Currency:', stmt.currency)
  console.log('Opening: ', stmt.openingBalance)
  console.log('Closing: ', stmt.closingBalance)
  console.log('Sum:     ', stmt.transactionSum)
  console.log('✅ Reconciled:', stmt.reconciled) // abs(opening + sum - closing) < 0.02
  if (!stmt.reconciled) {
    console.log('   Difference:', stmt.reconciliationDifference)
  }
  for (const tx of stmt.transactions) {
    console.log(
      `${tx.bookingDate}  ${tx.amount.toFixed(2)}  ${tx.cdtDbtInd}  ` +
      `${tx.counterparty.padEnd(30)}  ${tx.reference || tx.remittance}  ` +
      `fitId=${tx.fitId}${tx.reversal ? '  ⚠️ REVERSAL' : ''}${tx.fromBatch ? '  (batch)' : ''}`
    )
  }
}

if (result.errors.length) {
  console.error('Parse errors:', result.errors)
}
```

### 📂 Multi-file + ZIP merge

```typescript
import { parseManyXmlStrings } from 'iso20022-camt053-parser'
import JSZip from 'jszip' // bring your own ZIP lib (zero coupling)

const zip = await JSZip.loadAsync(fs.readFileSync('january.zip'))
const items = Object.entries(zip.files)
  .filter(([name, f]) => name.endsWith('.xml') && !f.dir)
  .map(async ([name, f]) => ({ xml: await f.async('string'), file: name }))

const result = parseManyXmlStrings(await Promise.all(items), { expandBatches: true })

console.log(`Processed ${result.filesProcessed} files → ${result.totalTransactions} unique transactions`)
console.log(`Across ${result.totalStatements} statements`)
console.log(`Auto-deduped by fitId`)
```

### 🌐 Browser usage (React / Vue / vanilla)

```typescript
// Inside your file drop handler:
async function onFile(file: File) {
  const xml = await file.text()
  const { statements, errors } = parseXmlString(xml, file.name)

  // Render statements + transactions → export to CSV / OFX / XLSX however you like
  return statements
}
```

## 📚 API

### `parseXmlString(xml, sourceFile, options?)`
Parse one XML string.

```typescript
{
  statements: Statement[],
  errors: string[]
}
```

### `parseManyXmlStrings(items, options?)`
Parse many files and merge, **deduping transactions by `fitId`**.

```typescript
items: Array<{ xml: string; file: string }>
→ ParseResult  // statements + flat deduped transactions[]
```

### `mergeResults(results[])`
Merge pre-obtained `ParseResult`s (also dedups by `fitId`).

### Types

```typescript
interface ParseOptions {
  expandBatches: boolean  // default true — split multiple <TxDtls> into individual rows
}

interface Statement {
  statementId: string
  iban: string
  bic: string              // BICFI (v08) or BIC (v02)
  currency: string
  openingBalance: number   // signed (DBIT → negative)
  closingBalance: number   // signed
  transactionSum: number
  reconciled: boolean      // abs(opening + sum - closing) < 0.02
  reconciliationDifference: number
  startDate: string        // YYYY-MM-DD
  endDate: string
  transactions: Transaction[]
  sourceFile: string
}

interface Transaction {
  fitId: string            // deterministic unique ID (OFX/QBO dedup key)
  bookingDate: string      // YYYY-MM-DD
  valueDate: string        // YYYY-MM-DD
  amount: number           // signed — positive = credit, negative = debit
  currency: string
  counterparty: string     // name
  counterpartyIban: string
  remittance: string       // merged Ustrd + QR/RF refs
  reference: string        // AcctSvcrRef / EndToEndId
  cdtDbtInd: 'DBIT' | 'CRDT'
  fromBatch: boolean       // true if expanded from multi-TxDtls
  reversal: boolean        // <RvslInd>true</RvslInd>
  statementId: string
  iban: string
  openingBalance: number   // from parent Statement (convenient for exporters)
  closingBalance: number   // from parent Statement
}
```

## 🔍 XSD coverage

| Element | Where it lives | Parser handling |
|---------|----------------|-----------------|
| `<Stmt>` / `<Ntfctn>` | Any xmlns | `localName === 'Stmt' \|\| 'Ntfctn'` |
| `<Bal><Tp><CdOrPrtry><Cd>OPBD</Cd>…</CdOrPrtry></Tp>` | v08 | Tp → CdOrPrtry → Cd chain |
| `<Bal><CdOrPrtry><Cd>OPBD</Cd>` | v02 | Direct child fallback |
| `<CdtDbtInd>` | Everywhere | `DBIT → -Math.abs(raw)`, `CRDT → +Math.abs(raw)` |
| `<RvslInd>true</RvslInd>` | `<Ntry>` or `<TxDtls>` | Flips the sign + `reversal: true` flag |
| `<Amt Ccy="CHF">2500.50</Amt>` | `<Ntry>` or `<TxDtls>` | Float parse, Ccy attr → currency |
| `<NtryDtls><TxDtls>…×N</TxDtls></NtryDtls>` | Batch entries | `expandBatches: true` → N rows, else 1 row |
| `<RltdPties><Cdtr><Pty><Nm>` | v08 counterparty | Pty → Nm path |
| `<RltdPties><Cdtr><Nm>` | v02 counterparty | Direct Nm fallback |
| `<RmtInf><Strd><CdtrRefInf><Ref>` | Swiss QR / RF reference | Merged into remittance description |
| `<Svcr><FinInstnId><BICFI>` | v08 BIC | Reads BICFI |
| `<Svcr><FinInstnId><BIC>` | v02 BIC | Fallback to BIC |
| `<BookgDt><DtTm>2026-11-10T00:00:00Z</DtTm></BookgDt>` | Full timestamp | `stripTime()` → `2026-11-10` |

## ⚡ Performance

| Size | Statements | Transactions | Time |
|------|-----------|-------------|------|
| 50 KB | 1 | 12 | < 5 ms |
| 500 KB | 3 | 150 | < 20 ms |
| 5 MB | 12 | 2,400 | < 150 ms |

(Single-threaded Chromium 120, ThinkPad X1 Carbon i7-1360P)

## 🛠️ Build yourself

```bash
git clone https://github.com/wangxf0892/iso20022-camt053-parser.git
cd iso20022-camt053-parser
npm install
npm run build
# → dist/index.esm.js + dist/index.cjs.js + dist/index.d.ts
```

## 📝 License

**MIT** — do whatever you want, just don't blame me if your bank sent malformed XML (I've seen some truly cursed ones).

## 🙏 Acknowledgements

Built by the CamtFlow team while refactoring our production parser at https://camt.wangdadi.xyz — a browser-only tool that takes raw CAMT.053/054 and spits out Xero `.OFX`, QuickBooks `.QBO`, Xero CSV, 3/4-column QBO CSV, and reconciliation-ready multi-sheet Excel.

Got a bank XML that breaks this parser? **Open an issue** with a redacted sample — I love weird CAMT edge cases.
