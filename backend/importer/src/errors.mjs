// Failure classes of the importer. A finding holds a code and a structural path
// only: never a value, a label or an unknown key name.

export const EXIT = { ok: 0, environment: 1, refused: 2, mismatch: 3, internal: 5 }

export class Refusal extends Error {
  // category: 'environment' (exit 1), 'refused' (exit 2) or 'mismatch' (exit 3).
  constructor(category, findings) {
    super(findings[0]?.code ?? category)
    this.name = 'Refusal'
    this.category = category
    this.findings = findings
  }
}

export const refuse = (code, path = '', category = 'refused') => {
  throw new Refusal(category, [{ code, path }])
}

export class Interrupted extends Error {
  constructor(signal) {
    super('interrupted')
    this.name = 'Interrupted'
    this.signal = signal
  }
}
