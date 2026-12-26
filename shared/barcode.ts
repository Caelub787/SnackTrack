export type BarcodeResult =
  | { ok: true; gtin: string; format: 'UPC-A' | 'UPC-E' | 'EAN-13' | 'EAN-8' | 'GTIN-14' }
  | { ok: false; reason: 'empty' | 'length' | 'check' }

/** Works for every GTIN length. Pass the digits without the check digit. */
export function checkDigit(body: string): number {
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48
    sum += i % 2 === 0 ? d * 3 : d
  }
  return (10 - (sum % 10)) % 10
}

export const hasValidCheck = (code: string) => checkDigit(code.slice(0, -1)) === Number(code.at(-1))

/** Turns the 8 digit UPC E (number system, 6 digits, check) into 12 digit UPC A. */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null
  const s = code[0]!
  const [a, b, c, d, e, f] = code.slice(1, 7) as unknown as [string, string, string, string, string, string]
  let body: string
  if (f === '0' || f === '1' || f === '2') body = `${s}${a}${b}${f}0000${c}${d}${e}`
  else if (f === '3') body = `${s}${a}${b}${c}00000${d}${e}`
  else if (f === '4') body = `${s}${a}${b}${c}${d}00000${e}`
  else body = `${s}${a}${b}${c}${d}${e}0000${f}`
  return body + code[7]
}

/**
 * Turns any supported barcode into one GTIN 14 padded with zeros.
 * `hint` comes from the scanner. An 8 digit code can be EAN 8 or UPC E, so the hint wins.
 */
export function normalizeBarcode(input: string, hint?: string): BarcodeResult {
  const code = input.replace(/[\s-]/g, '')
  if (!code) return { ok: false, reason: 'empty' }
  if (!/^\d+$/.test(code)) return { ok: false, reason: 'length' }
  const fmt = hint?.toLowerCase().replace(/[^a-z0-9]/g, '')

  if (code.length === 8 || (fmt === 'upce' && (code.length === 6 || code.length === 7))) {
    const tryUpcE = () => {
      let full = code
      if (code.length === 6) {
        const upcaBody = expandUpcE(`0${code}0`)
        if (!upcaBody) return null
        full = `0${code}${checkDigit(upcaBody.slice(0, 11))}`
      } else if (code.length === 7) {
        const upcaBody = expandUpcE(`${code}0`)
        if (!upcaBody) return null
        full = `${code}${checkDigit(upcaBody.slice(0, 11))}`
      }
      const a = expandUpcE(full)
      return a && hasValidCheck(a) ? a : null
    }
    const ean8 = code.length === 8 && hasValidCheck(code)
    if (fmt === 'ean8') return ean8 ? { ok: true, gtin: code.padStart(14, '0'), format: 'EAN-8' } : { ok: false, reason: 'check' }
    const a = tryUpcE()
    if (a) return { ok: true, gtin: a.padStart(14, '0'), format: 'UPC-E' }
    if (ean8 && fmt !== 'upce') return { ok: true, gtin: code.padStart(14, '0'), format: 'EAN-8' }
    return { ok: false, reason: 'check' }
  }
  if (code.length === 12 || code.length === 13 || code.length === 14) {
    if (!hasValidCheck(code) || /^0+$/.test(code)) return { ok: false, reason: 'check' }
    const gtin = code.padStart(14, '0')
    const format = code.length === 12 || (code.length === 13 && code[0] === '0') ? 'UPC-A' : code.length === 13 ? 'EAN-13' : 'GTIN-14'
    return { ok: true, gtin, format }
  }
  return { ok: false, reason: 'length' }
}

/** For barcodes inside data files, where leading zeros can be missing. */
export function normalizeDataBarcode(input: string): string | null {
  const code = input.replace(/\D/g, '').replace(/^0+/, '')
  if (code.length < 7 || code.length > 14) return null
  const padded = code.padStart(14, '0')
  return hasValidCheck(padded) ? padded : null
}

/** The shorter form that people see on the package. */
export function displayBarcode(gtin: string): string {
  if (gtin.startsWith('000000')) return gtin.slice(6)
  if (gtin.startsWith('00')) return gtin.slice(2)
  return gtin.startsWith('0') ? gtin.slice(1) : gtin
}

export const barcodeProblem = (r: Extract<BarcodeResult, { ok: false }>) =>
  r.reason === 'check'
    ? 'That number does not check out. One digit may be wrong.'
    : r.reason === 'empty'
      ? 'Type the numbers under the barcode.'
      : 'A barcode has 8, 12, or 13 digits.'
