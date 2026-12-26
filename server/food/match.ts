import type { Food } from '../../shared/nutrition.ts'

/** Puts the closest names first, with plain foods and people's own foods a little higher. */
export function matchScore(f: Food, q: string): number {
  const query = q.trim().toLowerCase()
  const name = f.name.toLowerCase()
  let n = 0
  if (name === query) n += 60
  if (name.startsWith(query)) n += 25
  if (new RegExp(`(^|[^a-z0-9])${query.replace(/[^a-z0-9 ]/g, '.')}`).test(name)) n += 10
  if (f.source === 'mine') n += 30
  if (f.source === 'shared') n += 15
  if (f.source === 'usda' && !f.gtin) n += /\braw\b/.test(name) ? 24 : 16
  return n - Math.min(20, name.length / 8)
}
