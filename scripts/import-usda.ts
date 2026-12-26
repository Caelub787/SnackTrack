/**
 * Loads USDA FoodData Central into the database. Run this on your own computer, not on Render.
 *
 *   npm run import:usda                       downloads the newest files and loads them
 *   npm run import:usda -- --basic            only the basic foods (small and quick)
 *   npm run import:usda -- --file path.zip    uses a file you already downloaded
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { parseArgs } from 'node:util'
import yauzl from 'yauzl'

const { values } = parseArgs({ options: { basic: { type: 'boolean' }, file: { type: 'string', multiple: true }, dir: { type: 'string', default: 'data' } } })
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.')
  process.exit(1)
}
const { importUsda } = await import('../server/food/import.ts')
const { pool } = await import('../server/db/index.ts')

const PAGE = 'https://fdc.nal.usda.gov/download-datasets/'
const SITE = 'https://fdc.nal.usda.gov'
const WANT = [
  { name: 'Foundation', re: /FoodData_Central_foundation_food_json_(\d{4}-\d{2}-\d{2})\.zip/g },
  { name: 'SR Legacy', re: /FoodData_Central_sr_legacy_food_json_(\d{4}-\d{2}(?:-\d{2})?)\.zip/g },
  { name: 'Branded', re: /FoodData_Central_branded_food_json_(\d{4}-\d{2}-\d{2})\.zip/g },
]

async function findFiles() {
  const res = await fetch(PAGE)
  if (!res.ok) throw new Error(`The USDA download page answered ${res.status}.`)
  const html = await res.text()
  return WANT.filter((w) => !values.basic || w.name !== 'Branded').map((w) => {
    const all = [...html.matchAll(w.re)].sort((a, b) => b[1]!.localeCompare(a[1]!))
    if (!all[0]) throw new Error(`Could not find the ${w.name} JSON file on ${PAGE}. Download it by hand and use --file.`)
    return { name: w.name, url: `${SITE}/fdc-datasets/${all[0][0]}`, file: all[0][0] }
  })
}

async function download(url: string, to: string) {
  if (existsSync(to)) return console.log(`Using ${to}, which is already here`)
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`Download failed with ${res.status}: ${url}`)
  const total = Number(res.headers.get('content-length') ?? 0)
  let got = 0
  let shown = 0
  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) {
      got += chunk.length
      const pct = total ? Math.floor((got / total) * 10) * 10 : 0
      if (pct > shown) console.log(`  ${(shown = pct)}%`)
      c.enqueue(chunk)
    },
  })
  await pipeline(Readable.fromWeb(res.body.pipeThrough(count) as any), createWriteStream(`${to}.part`))
  renameSync(`${to}.part`, to)
}

/** Reads the JSON inside the zip as a stream, so the big file is never written out or loaded whole. */
function openJson(file: string): () => Promise<AsyncIterable<Uint8Array>> {
  if (!file.endsWith('.zip')) return async () => createReadStream(file, { highWaterMark: 1 << 20 })
  return () =>
    new Promise((resolve, reject) => {
      yauzl.open(file, { lazyEntries: true }, (err, zip) => {
        if (err) return reject(err)
        zip.on('error', reject)
        zip.on('end', () => reject(new Error(`No JSON file inside ${file}`)))
        zip.on('entry', (e) => {
          if (!e.fileName.endsWith('.json')) return zip.readEntry()
          zip.openReadStream(e, (err2, stream) => (err2 ? reject(err2) : resolve(stream)))
        })
        zip.readEntry()
      })
    })
}

try {
  let files: { name: string; path: string }[]
  if (values.file?.length) files = values.file.map((f) => ({ name: path.basename(f), path: f }))
  else {
    mkdirSync(values.dir!, { recursive: true })
    files = []
    for (const f of await findFiles()) {
      const to = path.join(values.dir!, f.file)
      console.log(`Getting ${f.name}: ${f.url}`)
      await download(f.url, to)
      files.push({ name: f.name, path: to })
    }
  }
  for (const f of files) {
    console.log(`\nLoading ${f.name} (${Math.round(statSync(f.path).size / 1048576)} MB file)`)
    const r = await importUsda(openJson(f.path), { log: (m) => console.log(`  ${m}`) })
    console.log(`  Saved ${r.saved.toLocaleString('en-US')}, already up to date ${r.unchanged.toLocaleString('en-US')}, skipped ${r.skipped.toLocaleString('en-US')} old or unusable rows. Database is ${Math.round(r.mb)} MB.`)
    if (r.stoppedForSpace) console.log('  Stopped early to keep the database under its size limit. Everything loaded so far works.')
  }
  console.log('\nDone. You can run this again any time to refresh the data.')
} catch (e) {
  console.error(`\n${(e as Error).message}`)
  process.exitCode = 1
} finally {
  await pool.end()
}
