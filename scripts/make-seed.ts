/** Picks the starter foods out of the USDA SR Legacy file: npx tsx scripts/make-seed.ts path/to/sr_legacy.json */
import { readFileSync, writeFileSync } from 'node:fs'

process.env.DATABASE_URL ??= 'postgres://unused'
const { toUsdaRow } = await import('../server/food/usda.ts')
const WANT = `171688 173944 169097 167762 171711 169910 169124 171705 168153 174683 169118 169130 169949 170379 168462 168409 170457 169986 169988 168482 168874 170000 169230 169249 170108 168389 170393 171287 171477 171077 174032 175167 173686 174036 171265 173410 171284 170899 170851 168878 169704 168917 169737 173904 172687 174924 169761 171413 173573 173757 172421 173735 175200 170567 170178 170187 169640 170026`.split(' ').map(Number)
const foods = JSON.parse(readFileSync(process.argv[2]!, 'utf8')).SRLegacyFoods as any[]
const rows = WANT.map((id) => toUsdaRow(foods.find((f) => f.fdcId === id))).filter(Boolean)
writeFileSync(new URL('./seed-foods.json', import.meta.url), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`)
console.log(rows.map((r) => `${r!.fdcId} ${r!.name} | ${r!.household} | ${r!.nutrients[0]} ${r!.zeroDefault ? 'zero' : ''}`).join('\n'))
