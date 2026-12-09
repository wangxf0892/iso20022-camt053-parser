// ============================================================================
// Clean types — no commercial/license coupling.
// ============================================================================

/** A single normalised transaction row (post-batch-expansion). */
export interface Transaction {
  /** Deterministic unique ID for OFX/QBO import dedup. */
  fitId: string
  /** ISO date YYYY-MM-DD */
  bookingDate: string
  /** ISO date YYYY-MM-DD (may be empty) */
  valueDate: string
  /** Signed amount: positive = credit, negative = debit. */
  amount: number
  /** Currency code (EUR, CHF, GBP, …) */
  currency: string
  /** Counterparty display name. */
  counterparty: string
  /** Counterparty IBAN (if present). */
  counterpartyIban: string
  /** Remittance / description (merged Ustrd + Strd refs). */
  remittance: string
  /** End-to-end or AcctSvcr reference (raw). */
  reference: string
  /** "DBIT" | "CRDT" */
  cdtDbtInd: 'DBIT' | 'CRDT'
  /** True if produced from a <TxDtls> batch expansion. */
  fromBatch: boolean
  /** True if <RvslInd> = true — the sign has been flipped. */
  reversal: boolean
  /** Parent statementId (for multi-file grouping). */
  statementId: string
  /** Parent IBAN. */
  iban: string
  /** Opening balance from the owning statement. */
  openingBalance: number
  /** Closing balance from the owning statement. */
  closingBalance: number
}

/** Parsed <Stmt> or <Ntfctn>. */
export interface Statement {
  /** Stmt > Id */
  statementId: string
  /** Stmt > Acct > Id > IBAN (fallback Othr > Id). */
  iban: string
  /** Stmt > Acct > Ccy */
  currency: string
  /** Stmt > Acct > Svcr > FinInstnId > BICFI (or legacy BIC). */
  bic: string
  /** Opening balance (OPBD / PRCD). */
  openingBalance: number
  /** Closing balance (CLBD). */
  closingBalance: number
  /** Sum of signed transaction amounts. */
  transactionSum: number
  /** True when abs(opening + sum - closing) < 0.02 */
  reconciled: boolean
  /** Raw difference amount (when not reconciled). */
  reconciliationDifference: number
  /** Book date of earliest transaction. */
  startDate: string
  /** Book date of latest transaction. */
  endDate: string
  /** All transactions belonging to this statement. */
  transactions: Transaction[]
  /** Source file name (for multi-file UX). */
  sourceFile: string
}

/** Aggregate parse result across 1..N files. */
export interface ParseResult {
  statements: Statement[]
  transactions: Transaction[]
  totalTransactions: number
  totalStatements: number
  filesProcessed: number
  errors: string[]
}

/** Public runtime settings. */
export interface ParseOptions {
  /** Expand batch entries (>1 TxDtls inside one Ntry) into individual rows. Default true. */
  expandBatches: boolean
}

export const DEFAULT_PARSE_OPTIONS: ParseOptions = {
  expandBatches: true,
}
