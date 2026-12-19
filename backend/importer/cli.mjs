#!/usr/bin/env node
// Command line of the importer's dry run. Prints codes, totals and hashes only;
// everything else is in the private report. See README.md.
import { parseArgs } from 'node:util'
import { EXIT, Interrupted } from './src/errors.mjs'
import { PURPOSES, TOOL_VERSION } from './src/constants.mjs'
import { run } from './src/run.mjs'

const USAGE = `Usage:
  node backend/importer/cli.mjs dry-run --dataset FILE --working FILE --profile FILE
       --purpose ${PURPOSES.join('|')} --report NEW_FILE
       [--expect-dataset-sha256 HEX] [--expect-working-sha256 HEX]
       [--structure-report FILE] [--historical-report FILE]
  node backend/importer/cli.mjs verify (same arguments) --accepted-report FILE

Reads private files, writes one private report, never contacts a database.
`
const FLAGS = {
  dataset: 'dataset', working: 'working', profile: 'profile', purpose: 'purpose', report: 'report',
  'expect-dataset-sha256': 'expectDataset', 'expect-working-sha256': 'expectWorking',
  'structure-report': 'structureReport', 'historical-report': 'historicalReport', 'accepted-report': 'acceptedReport'
}

function parse(argv) {
  const { values, positionals, tokens } = parseArgs({
    args: argv, strict: true, allowPositionals: true, tokens: true,
    options: Object.fromEntries(Object.keys(FLAGS).map(name => [name, { type: 'string' }]))
  })
  const names = tokens.filter(token => token.kind === 'option').map(token => token.name)
  if (new Set(names).size !== names.length || positionals.length !== 1) throw new Error('usage')
  const [command] = positionals
  const required = ['dataset', 'working', 'profile', 'purpose', 'report', ...(command === 'verify' ? ['accepted-report'] : [])]
  if (!['dry-run', 'verify'].includes(command) || required.some(name => !values[name])) throw new Error('usage')
  if (command === 'dry-run' && values['accepted-report'] !== undefined) throw new Error('usage')
  if (!PURPOSES.includes(values.purpose)) throw new Error('usage')
  for (const name of ['expect-dataset-sha256', 'expect-working-sha256']) {
    if (values[name] !== undefined && !/^[0-9a-f]{64}$/.test(values[name])) throw new Error('usage')
  }
  return { command, ...Object.fromEntries(Object.entries(values).map(([name, value]) => [FLAGS[name], value])) }
}

const print = line => process.stdout.write(line + '\n')

async function main() {
  let options
  try { options = parse(process.argv.slice(2)) } catch {
    // The parser's message would quote the arguments.
    process.stderr.write(USAGE)
    return EXIT.environment
  }
  let signal
  for (const [name, number] of [['SIGHUP', 1], ['SIGINT', 2], ['SIGTERM', 15]]) process.on(name, () => { signal ??= number })
  const { status, outcome, findings, total, result, warnings } = await run(options, {
    onStep() { if (signal) throw new Interrupted(signal) }
  })
  print(`axel-importer ${TOOL_VERSION} ${options.command}: ${outcome}`)
  if (result) {
    print(`plan       ${result.binding.planSha256}`)
    print(`acceptance ${result.acceptanceSha256}`)
    for (const { name, pass, failures } of result.checks) print(`${pass ? 'pass' : 'FAIL'} ${name}${pass ? '' : ` (${failures})`}`)
    print(`structure diagnostic: ${result.structureDiagnostic.status}`)
  }
  const codes = new Map()
  for (const { code } of findings) codes.set(code, (codes.get(code) ?? 0) + 1)
  for (const [code, count] of codes) print(`finding ${code}: ${count}`)
  if (total > findings.length) print(`findings in total: ${total}`)
  for (const { code, count } of warnings) print(`warning ${code}: ${count}`)
  return status
}

// A reader that closes the pipe early (head) changes neither result nor status.
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {})

main().then(status => { process.exitCode = status }, () => {
  process.stdout.write('axel-importer: internal-error\n')
  process.exitCode = EXIT.internal
})
