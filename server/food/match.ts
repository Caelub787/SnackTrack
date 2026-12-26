import type { Food } from '../../shared/nutrition.ts'

/** Puts the closest names first, with plain foods and people's own foods a little higher. */
export function matchScore(f: Food, q: string): number {
  const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const query = plain(q)
  const name = plain(f.name)
  let n = 0
  if (name === query) n += 60
  if (name.startsWith(query)) n += 25
  if (` ${name}`.includes(` ${query}`)) n += 10
  if (f.source === 'mine') n += 30
  if (f.source === 'shared') n += 15
  if (f.source === 'usda' && !f.gtin) n += /\braw\b/.test(name) ? 24 : 16
  if (f.source === 'usda' && !f.gtin && /\bwhole\b/.test(name)) n += 12
  // "egg" should find a plain egg before a candy named Egg.
  if (f.source === 'usda' && !f.gtin) {
    const words = (t: string) => t.split(' ').filter(Boolean).map((w) => w.replace(/(?<=[a-z]{2})(es|s)$/, ''))
    const [want, have] = [words(query), words(name)]
    // USDA names go from wide to narrow, like "Chicken, broilers or fryers, breast, cooked".
    const kind = words(plain(f.name.split(',')[0]!))
    if (want.length && want.every((w) => have.includes(w)) && have[0] === want[0]) n += kind.every((w) => want.includes(w)) ? 65 : 10
  }
  return n - Math.min(20, name.length / 8)
}
