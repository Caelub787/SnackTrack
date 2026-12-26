/**
 * Finds each food inside a huge USDA JSON file without loading the file.
 * The file looks like {"BrandedFoods":[{...},{...}]}, so records sit at depth 3.
 */
export async function* jsonRecords(input: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  let depth = 0
  let inString = false
  let escaped = false
  let parts: Buffer[] = []
  let recording = false
  for await (const part of input) {
    const buf = Buffer.isBuffer(part) ? part : Buffer.from(part)
    let start = 0
    for (let i = 0; i < buf.length; i++) {
      const c = buf[i]!
      if (inString) {
        if (escaped) escaped = false
        else if (c === 92) escaped = true
        else if (c === 34) inString = false
        continue
      }
      if (c === 34) inString = true
      else if (c === 123 || c === 91) {
        depth++
        if (depth === 3 && c === 123 && !recording) {
          recording = true
          start = i
          parts = []
        }
      } else if (c === 125 || c === 93) {
        depth--
        if (recording && depth === 2) {
          parts.push(buf.subarray(start, i + 1))
          yield Buffer.concat(parts).toString('utf8')
          parts = []
          recording = false
        }
      }
    }
    if (recording) parts.push(Buffer.from(buf.subarray(start)))
  }
}
