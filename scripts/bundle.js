// Minimal CommonJS/ESM bundler — one file, no rollup/esbuild needed.
// TypeScript handles type declarations; this script only joins the JS output.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dist = resolve(__dirname, '..', 'dist')

// ESM bundle — concatenate compiled tsc output
const files = ['hash.js', 'format.js', 'types.js', 'parser.js', 'index.js']
let esm = ''
for (const f of files) {
  const p = resolve(dist, f)
  esm += readFileSync(p, 'utf8') + '\n'
}
writeFileSync(resolve(dist, 'index.esm.js'), esm)

// CJS bundle — wrap in module.exports
let cjs = esm
  .replace(/^export type /gm, '// export type ')
  .replace(/^export function /gm, 'function ')
  .replace(/^export const /gm, 'const ')
  .replace(/^export \{[^}]+\}$/gm, '')
cjs += '\nmodule.exports = { parseXmlString, parseManyXmlStrings, mergeResults, DEFAULT_PARSE_OPTIONS, shortHash, stripTime, parseIsoDate };\n'
writeFileSync(resolve(dist, 'index.cjs.js'), cjs)

console.log('Bundle OK → dist/index.esm.js + dist/index.cjs.js')
