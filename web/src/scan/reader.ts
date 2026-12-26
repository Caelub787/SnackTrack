import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

export interface Found {
  code: string
  format: string
}
type Source = HTMLVideoElement | ImageBitmap | HTMLCanvasElement
interface Detector {
  detect(s: Source): Promise<{ rawValue: string; format: string }[]>
}
const FORMATS = ['upc_a', 'upc_e', 'ean_13', 'ean_8'] as const

let own: Promise<Detector> | null = null
/** ZXing as WebAssembly, from our own server. */
function backup(): Promise<Detector> {
  own ??= import('barcode-detector/ponyfill')
    .then(({ BarcodeDetector, prepareZXingModule }) => {
      prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } })
      return new BarcodeDetector({ formats: [...FORMATS] }) as unknown as Detector
    })
    .catch((e) => {
      own = null
      throw e
    })
  return own
}
/** The one built into the browser when it knows all the formats, and ours everywhere else. */
export async function getDetector(forceBackup = false): Promise<Detector> {
  const Native = (globalThis as any).BarcodeDetector
  if (Native && !forceBackup) {
    try {
      const have: string[] = await Native.getSupportedFormats()
      if (FORMATS.every((f) => have.includes(f))) return new Native({ formats: [...FORMATS] })
    } catch {}
  }
  return backup()
}
export async function readPhoto(file: File): Promise<Found | null> {
  const img = await createImageBitmap(file)
  // Our own reader looks harder at still pictures. Big photos are tried at two sizes.
  const d = await backup()
  try {
    for (const max of [1600, 900, 2600]) {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      const r = (await d.detect(c))[0]
      if (r) return { code: r.rawValue, format: r.format }
      if (k === 1) break
    }
    return null
  } finally {
    img.close()
  }
}
