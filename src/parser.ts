// ============================================================================
// iso20022-camt053-parser — Namespace-agnostic CAMT.053 / CAMT.054 parser
//
// Walks via element.localName so v02 / v04 / v08 / v10 all parse identically,
// regardless of xmlns declarations. Zero external dependencies.
//
// Works with: UBS, PostFinance, Rabobank, ING, Sparkasse, Deutsche Bank,
// Commerzbank, Santander, BBVA, Caixa, Crédit Agricole, Société Générale,
// Barclays, NatWest — any SWIFT-compliant ISO 20022 CAMT.053/054 issuer.
// ============================================================================

import type { ParseOptions, ParseResult, Statement, Transaction } from './types'
import { shortHash } from './hash'
import { stripTime, parseIsoDate } from './format'

// ---------------------------------------------------------------------------
// Small namespace-agnostic DOM helpers
// ---------------------------------------------------------------------------

function isDocument(v: unknown): boolean {
  return typeof (v as any) === 'object' && v !== null && 'documentElement' in (v as any)
}

function children(parent: Element | Document | null, localName: string): Element[] {
  if (!parent) return []
  const out: Element[] = []
  const nodes = isDocument(parent)
    ? (parent as Document).documentElement.children
    : (parent as Element).children
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i]
    if (el.localName === localName) out.push(el)
  }
  return out
}

function firstChild(parent: Element | Document | null, localName: string): Element | null {
  if (!parent) return null
  const nodes = isDocument(parent)
    ? (parent as Document).documentElement.children
    : (parent as Element).children
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i]
    if (el.localName === localName) return el
  }
  return null
}

function textOfAny(root: Element | Document | null, localName: string): string {
  if (!root) return ''
  const stack: Element[] = [isDocument(root) ? (root as Document).documentElement : (root as Element)]
  while (stack.length) {
    const el = stack.pop()!
    if (el.localName === localName) return el.textContent?.trim() ?? ''
    for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i])
  }
  return ''
}

function attrOfAny(root: Element | Document | null, localName: string, attr: string): string {
  if (!root) return ''
  const stack: Element[] = [isDocument(root) ? (root as Document).documentElement : (root as Element)]
  while (stack.length) {
    const el = stack.pop()!
    if (el.localName === localName) {
      const v = el.getAttribute(attr)
      if (v) return v
    }
    for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i])
  }
  return ''
}

// ---------------------------------------------------------------------------
// Statement-level extraction
// ---------------------------------------------------------------------------

function extractBic(acctEl: Element | null): string {
  if (!acctEl) return ''
  const svcr = firstChild(acctEl, 'Svcr')
  if (!svcr) return ''
  const fin = firstChild(svcr, 'FinInstnId') ?? firstChild(svcr, 'FI')
  if (!fin) return ''
  const bicfi = firstChild(fin, 'BICFI')
  if (bicfi?.textContent) return bicfi.textContent.trim()
  const bic = firstChild(fin, 'BIC')
  if (bic?.textContent) return bic.textContent.trim()
  return ''
}

function extractIban(acctEl: Element | null): string {
  if (!acctEl) return ''
  const id = firstChild(acctEl, 'Id')
  if (!id) return ''
  const iban = firstChild(id, 'IBAN')
  if (iban?.textContent) return iban.textContent.trim()
  const othr = firstChild(id, 'Othr')
  if (othr) {
    const oid = firstChild(othr, 'Id')
    if (oid?.textContent) return oid.textContent.trim()
  }
  return ''
}

function extractCurrency(acctEl: Element | null, fallback: string): string {
  if (!acctEl) return fallback || ''
  const ccy = firstChild(acctEl, 'Ccy')
  if (ccy?.textContent) return ccy.textContent.trim()
  return fallback || ''
}

interface Balance {
  amount: number
  cdtDbtInd: 'CRDT' | 'DBIT'
}

function extractBalance(balList: Element[], codes: string[]): Balance | null {
  for (const bal of balList) {
    // v02: <CdOrPrtry> direct child  |  v08: <Tp><CdOrPrtry>
    let cdOrPrtry = firstChild(bal, 'CdOrPrtry')
    if (!cdOrPrtry) {
      const tp = firstChild(bal, 'Tp')
      if (tp) cdOrPrtry = firstChild(tp, 'CdOrPrtry')
    }
    const cd = cdOrPrtry ? firstChild(cdOrPrtry, 'Cd') : null
    if (cd?.textContent && codes.includes(cd.textContent.trim())) {
      const amtEl = firstChild(bal, 'Amt')
      const raw = parseFloat(amtEl?.textContent?.trim() ?? '0') || 0
      const ind = firstChild(bal, 'CdtDbtInd')?.textContent?.trim() ?? 'CRDT'
      return {
        amount: ind === 'DBIT' ? -Math.abs(raw) : Math.abs(raw),
        cdtDbtInd: ind === 'DBIT' ? 'DBIT' : 'CRDT',
      }
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Transaction-level extraction
// ---------------------------------------------------------------------------

function extractCounterpartyFromRltd(
  rltd: Element,
  cdtDbtInd: 'DBIT' | 'CRDT',
): { name: string; iban: string } {
  const pLocal = cdtDbtInd === 'DBIT' ? 'Cdtr' : 'Dbtr'
  const aLocal = cdtDbtInd === 'DBIT' ? 'CdtrAcct' : 'DbtrAcct'

  const partyEl = firstChild(rltd, pLocal)
  let name = ''
  if (partyEl) {
    // v08: <Cdtr><Pty><Nm>  |  v02: <Cdtr><Nm>
    const pty = firstChild(partyEl, 'Pty')
    const nm = pty ? firstChild(pty, 'Nm') : null
    if (nm?.textContent) name = nm.textContent.trim()
    if (!name) {
      const nm2 = firstChild(partyEl, 'Nm')
      if (nm2?.textContent) name = nm2.textContent.trim()
    }
  }

  const acctEl = firstChild(rltd, aLocal)
  let iban = ''
  if (acctEl) {
    const id = firstChild(acctEl, 'Id')
    const ibanEl = id ? firstChild(id, 'IBAN') : null
    if (ibanEl?.textContent) iban = ibanEl.textContent.trim()
  }
  return { name, iban }
}

function extractCounterparty(
  ntryEl: Element,
  cdtDbtInd: 'DBIT' | 'CRDT',
): { name: string; iban: string } {
  const rltd = firstChild(ntryEl, 'RltdPties')
  if (!rltd) return { name: '', iban: '' }

  const txDtlsChildren = children(firstChild(ntryEl, 'NtryDtls'), 'TxDtls')
  if (txDtlsChildren.length === 1) {
    const innerRltd = firstChild(txDtlsChildren[0], 'RltdPties')
    if (innerRltd) return extractCounterpartyFromRltd(innerRltd, cdtDbtInd)
  }
  return extractCounterpartyFromRltd(rltd, cdtDbtInd)
}

function extractRemittance(txEl: Element | null, fallback: string): string {
  if (!txEl) return fallback
  const rmtInf = firstChild(txEl, 'RmtInf')
  if (!rmtInf) return fallback

  const parts: string[] = []
  for (const u of children(rmtInf, 'Ustrd')) {
    const t = u.textContent?.trim()
    if (t) parts.push(t)
  }
  for (const s of children(rmtInf, 'Strd')) {
    const cdtrRefInf = firstChild(s, 'CdtrRefInf')
    if (cdtrRefInf) {
      const ref = firstChild(cdtrRefInf, 'Ref')
      if (ref?.textContent) parts.push(ref.textContent.trim())
    }
  }
  const merged = parts.join(' ').trim()
  return merged || fallback
}

function extractRefs(txEl: Element | null): {
  acctSvcrRef: string
  endToEndId: string
  ntryRef: string
} {
  if (!txEl) return { acctSvcrRef: '', endToEndId: '', ntryRef: '' }
  const refs = firstChild(txEl, 'Refs')
  return {
    acctSvcrRef: refs ? textOfAny(refs, 'AcctSvcrRef') : '',
    endToEndId: refs ? textOfAny(refs, 'EndToEndId') : '',
    ntryRef: textOfAny(txEl, 'NtryRef'),
  }
}

function extractAmtSign(
  amtText: string,
  cdtDbtInd: 'DBIT' | 'CRDT',
  rvslInd: boolean,
): { amount: number; cdtDbtInd: 'DBIT' | 'CRDT' } {
  const raw = parseFloat(amtText) || 0
  let sign = cdtDbtInd === 'DBIT' ? -1 : 1
  if (rvslInd) sign *= -1
  const finalInd: 'DBIT' | 'CRDT' = sign < 0 ? 'DBIT' : 'CRDT'
  return { amount: Math.abs(raw) * sign, cdtDbtInd: finalInd }
}

function extractBookgDt(ntryEl: Element | null): string {
  if (!ntryEl) return ''
  const bg = firstChild(ntryEl, 'BookgDt')
  if (!bg) return ''
  const dt = firstChild(bg, 'Dt')
  if (dt?.textContent) return stripTime(dt.textContent.trim())
  const dtTm = firstChild(bg, 'DtTm')
  if (dtTm?.textContent) return stripTime(dtTm.textContent.trim())
  return ''
}

function extractValDt(ntryEl: Element | null): string {
  if (!ntryEl) return ''
  const vd = firstChild(ntryEl, 'ValDt')
  if (!vd) return ''
  const dt = firstChild(vd, 'Dt')
  if (dt?.textContent) return stripTime(dt.textContent.trim())
  const dtTm = firstChild(vd, 'DtTm')
  if (dtTm?.textContent) return stripTime(dtTm.textContent.trim())
  return ''
}

function buildFitId(opts: {
  txRefs: { acctSvcrRef: string; endToEndId: string }
  ntryAcctSvcrRef: string
  ntryRef: string
  iban: string
  bookingDate: string
  signedAmount: number
  counterparty: string
  index: number
}): string {
  const { txRefs, ntryAcctSvcrRef, ntryRef, iban, bookingDate, signedAmount, counterparty, index } = opts
  const skip = new Set(['', 'NOTPROVIDED', 'N/A', 'NOT PROVIDED', 'TBD'])

  if (txRefs.acctSvcrRef && !skip.has(txRefs.acctSvcrRef)) return txRefs.acctSvcrRef
  if (txRefs.endToEndId && !skip.has(txRefs.endToEndId)) return txRefs.endToEndId
  if (ntryAcctSvcrRef && !skip.has(ntryAcctSvcrRef)) return ntryAcctSvcrRef
  if (ntryRef && !skip.has(ntryRef)) return ntryRef
  const seed = `${iban}|${bookingDate}|${signedAmount.toFixed(2)}|${counterparty}|${index}`
  return `CAMT-${shortHash(seed)}`
}

// ---------------------------------------------------------------------------
// Statement parsing
// ---------------------------------------------------------------------------

function parseStatement(
  stmtEl: Element,
  sourceFile: string,
  options: ParseOptions,
): Statement {
  const idText = textOfAny(stmtEl, 'Id') || `stmt-${shortHash(sourceFile + stmtEl.localName)}`
  const acctEl = firstChild(stmtEl, 'Acct')

  const balances = children(stmtEl, 'Bal')
  const opBal = extractBalance(balances, ['OPBD', 'PRCD'])
  const clBal = extractBalance(balances, ['CLBD'])

  const ntrys = children(stmtEl, 'Ntry')
  const firstAmtCcy = ntrys.length > 0 ? attrOfAny(ntrys[0], 'Amt', 'Ccy') : ''

  const iban = extractIban(acctEl)
  const bic = extractBic(acctEl)
  const currency = extractCurrency(acctEl, firstAmtCcy)

  const openingBalance = opBal?.amount ?? 0
  const closingBalance = clBal?.amount ?? 0

  const transactions: Transaction[] = []
  let txIndex = 0

  for (const ntry of ntrys) {
    const ntryDtls = firstChild(ntry, 'NtryDtls')
    const txDtlsList = ntryDtls ? children(ntryDtls, 'TxDtls') : []

    const ntryAmtText = textOfAny(ntry, 'Amt') || '0'
    const ntryCcy = attrOfAny(ntry, 'Amt', 'Ccy') || currency
    const ntryCdtDbtInd = textOfAny(ntry, 'CdtDbtInd') as 'DBIT' | 'CRDT'
    const ntryRvslInd = textOfAny(ntry, 'RvslInd') === 'true'
    const ntryBookgDt = extractBookgDt(ntry)
    const ntryValDt = extractValDt(ntry)
    const ntryRefsObj = extractRefs(ntry)
    const addtlNtryInf = textOfAny(ntry, 'AddtlNtryInf')
    const ntryCcyForAmt: 'DBIT' | 'CRDT' = ntryCdtDbtInd === 'DBIT' ? 'DBIT' : 'CRDT'

    if (txDtlsList.length > 1 && options.expandBatches) {
      txDtlsList.forEach((tx) => {
        const txAmtText = textOfAny(tx, 'Amt') || ntryAmtText
        const txCcy = attrOfAny(tx, 'Amt', 'Ccy') || ntryCcy
        const txCdTxt = textOfAny(tx, 'CdtDbtInd')
        const txCdtDbtInd: 'DBIT' | 'CRDT' =
          txCdTxt === 'DBIT' ? 'DBIT' : txCdTxt === 'CRDT' ? 'CRDT' : ntryCcyForAmt
        const txRvslInd = textOfAny(tx, 'RvslInd') === 'true' || ntryRvslInd
        const txBookgDt = extractBookgDt(tx) || ntryBookgDt
        const txValDt = extractValDt(tx) || ntryValDt
        const txRefsObj = extractRefs(tx)
        const { amount: signed, cdtDbtInd: finalInd } = extractAmtSign(
          txAmtText,
          txCdtDbtInd,
          txRvslInd,
        )

        const txRltd = firstChild(tx, 'RltdPties')
        const counterparty = txRltd
          ? extractCounterpartyFromRltd(txRltd, txCdtDbtInd)
          : extractCounterparty(ntry, txCdtDbtInd)

        const remittance = extractRemittance(tx, addtlNtryInf)
        const reference =
          txRefsObj.acctSvcrRef || txRefsObj.endToEndId || ntryRefsObj.ntryRef || ''

        const fitId = buildFitId({
          txRefs: txRefsObj,
          ntryAcctSvcrRef: ntryRefsObj.acctSvcrRef,
          ntryRef: ntryRefsObj.ntryRef,
          iban,
          bookingDate: txBookgDt,
          signedAmount: signed,
          counterparty: counterparty.name,
          index: txIndex,
        })

        transactions.push({
          fitId,
          bookingDate: txBookgDt,
          valueDate: txValDt,
          amount: signed,
          currency: txCcy,
          counterparty: counterparty.name,
          counterpartyIban: counterparty.iban,
          remittance,
          reference,
          cdtDbtInd: finalInd,
          fromBatch: true,
          reversal: txRvslInd,
          statementId: idText,
          iban,
          openingBalance,
          closingBalance,
        })
        txIndex++
      })
    } else {
      const amtText =
        txDtlsList.length === 1 ? textOfAny(txDtlsList[0], 'Amt') || ntryAmtText : ntryAmtText
      const ccy =
        txDtlsList.length === 1
          ? attrOfAny(txDtlsList[0], 'Amt', 'Ccy') || ntryCcy
          : ntryCcy
      const txCdTxt = txDtlsList.length === 1 ? textOfAny(txDtlsList[0], 'CdtDbtInd') : ''
      const cdtDbtInd: 'DBIT' | 'CRDT' =
        txCdTxt === 'DBIT' ? 'DBIT' : txCdTxt === 'CRDT' ? 'CRDT' : ntryCcyForAmt
      const rvslInd =
        (txDtlsList.length === 1 && textOfAny(txDtlsList[0], 'RvslInd') === 'true') || ntryRvslInd

      const bookgDt =
        txDtlsList.length === 1 ? extractBookgDt(txDtlsList[0]) || ntryBookgDt : ntryBookgDt
      const valDt =
        txDtlsList.length === 1 ? extractValDt(txDtlsList[0]) || ntryValDt : ntryValDt

      const txRefsObj =
        txDtlsList.length === 1
          ? extractRefs(txDtlsList[0])
          : { acctSvcrRef: '', endToEndId: '', ntryRef: ntryRefsObj.ntryRef }

      const { amount: signed, cdtDbtInd: finalInd } = extractAmtSign(amtText, cdtDbtInd, rvslInd)

      let counterparty = extractCounterparty(ntry, cdtDbtInd)
      if (txDtlsList.length === 1) {
        const rltd = firstChild(txDtlsList[0], 'RltdPties')
        if (rltd) counterparty = extractCounterpartyFromRltd(rltd, cdtDbtInd)
      }

      const txForRmt = txDtlsList.length === 1 ? txDtlsList[0] : ntry
      const remittance = extractRemittance(txForRmt, addtlNtryInf)
      const reference =
        txRefsObj.acctSvcrRef || txRefsObj.endToEndId || ntryRefsObj.ntryRef || ''

      const fitId = buildFitId({
        txRefs: txRefsObj,
        ntryAcctSvcrRef: ntryRefsObj.acctSvcrRef,
        ntryRef: ntryRefsObj.ntryRef,
        iban,
        bookingDate: bookgDt,
        signedAmount: signed,
        counterparty: counterparty.name,
        index: txIndex,
      })

      transactions.push({
        fitId,
        bookingDate: bookgDt,
        valueDate: valDt,
        amount: signed,
        currency: ccy,
        counterparty: counterparty.name,
        counterpartyIban: counterparty.iban,
        remittance,
        reference,
        cdtDbtInd: finalInd,
        fromBatch: txDtlsList.length > 0,
        reversal: rvslInd,
        statementId: idText,
        iban,
        openingBalance,
        closingBalance,
      })
      txIndex++
    }
  }

  const transactionSum = transactions.reduce((s, t) => s + t.amount, 0)
  const diff = Math.abs(openingBalance + transactionSum - closingBalance)
  const reconciled = diff < 0.02

  const sortedDates = transactions.map((t) => t.bookingDate).filter(Boolean).sort()
  const startDate = sortedDates[0] || ''
  const endDate = sortedDates[sortedDates.length - 1] || ''

  return {
    statementId: idText,
    iban,
    currency,
    bic,
    openingBalance,
    closingBalance,
    transactionSum,
    reconciled,
    reconciliationDifference: diff,
    startDate,
    endDate,
    transactions,
    sourceFile,
  }
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/** Parse a single CAMT.053 / CAMT.054 XML string. */
export function parseXmlString(
  xml: string,
  sourceFile: string,
  options: ParseOptions = { expandBatches: true },
): { statements: Statement[]; errors: string[] } {
  const errors: string[] = []
  let doc: Document
  try {
    const parser = new DOMParser()
    doc = parser.parseFromString(xml, 'application/xml')
    const perrList =
      typeof (doc as any).querySelector === 'function'
        ? (doc as any).querySelector('parsererror')
        : (doc as any).documentElement?.getElementsByTagName
          ? (doc as any).documentElement.getElementsByTagName('parsererror')[0]
          : null
    if (perrList) {
      errors.push(`[${sourceFile}] XML parse error: ${(perrList as Element).textContent ?? 'unknown'}`)
      return { statements: [], errors }
    }
  } catch (e: any) {
    errors.push(`[${sourceFile}] Failed to parse XML: ${e?.message ?? e}`)
    return { statements: [], errors }
  }

  const allElements = doc.documentElement.getElementsByTagName('*')
  const stmts: Element[] = []
  for (let i = 0; i < allElements.length; i++) {
    const el = allElements[i] as Element
    if (el.localName === 'Stmt' || el.localName === 'Ntfctn') stmts.push(el)
  }

  if (stmts.length === 0) {
    errors.push(`[${sourceFile}] No <Stmt> or <Ntfctn> found. Is this a CAMT.053/054 file?`)
    return { statements: [], errors }
  }

  const statements: Statement[] = []
  for (const s of stmts) {
    try {
      statements.push(parseStatement(s, sourceFile, options))
    } catch (e: any) {
      errors.push(`[${sourceFile}] Failed to parse statement: ${e?.message ?? e}`)
    }
  }
  return { statements, errors }
}

/** Merge multiple parse results, deduping flat transactions by fitId. */
export function mergeResults(results: ParseResult[]): ParseResult {
  const statements: Statement[] = []
  const seen = new Map<string, Transaction>()
  const allErrors: string[] = []
  let filesProcessed = 0

  for (const r of results) {
    statements.push(...r.statements)
    filesProcessed += r.filesProcessed
    allErrors.push(...r.errors)
    for (const t of r.transactions) {
      if (!seen.has(t.fitId)) seen.set(t.fitId, t)
    }
  }

  const transactions = Array.from(seen.values()).sort((a, b) => {
    if (a.bookingDate !== b.bookingDate) return a.bookingDate.localeCompare(b.bookingDate)
    return a.amount - b.amount
  })

  return {
    statements,
    transactions,
    totalTransactions: transactions.length,
    totalStatements: statements.length,
    filesProcessed,
    errors: allErrors,
  }
}

/** Parse many XML strings and merge into a single result. */
export function parseManyXmlStrings(
  items: Array<{ xml: string; file: string }>,
  options: ParseOptions = { expandBatches: true },
): ParseResult {
  const perFile: ParseResult[] = items.map(({ xml, file }) => {
    const { statements, errors } = parseXmlString(xml, file, options)
    const txs = statements.flatMap((s) => s.transactions)
    return {
      statements,
      transactions: txs,
      totalTransactions: txs.length,
      totalStatements: statements.length,
      filesProcessed: 1,
      errors,
    }
  })
  return mergeResults(perFile)
}

export type { ParseResult, Statement, Transaction, ParseOptions }
export { parseIsoDate, stripTime }
