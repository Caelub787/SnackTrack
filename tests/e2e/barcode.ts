/** Draws a UPC A barcode, as a fake camera film (y4m) or as an SVG. */
import { writeFileSync } from 'node:fs'

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
export function upcBars(code: string) {
  const left = [...code.slice(0, 6)].map((d) => L[+d]!).join('')
  const right = [...code.slice(6)].map((d) => L[+d]!.replace(/[01]/g, (b) => (b === '0' ? '1' : '0'))).join('')
  return `101${left}01010${right}101`
}
export function upcSvg(code: string) {
  const bars = [...upcBars(code)].map((b, i) => (b === '1' ? `<rect x="${60 + i * 5}" y="60" width="5" height="220"/>` : '')).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340"><rect width="600" height="340" fill="#fff"/>${bars}</svg>`
}
export function upcFilm(code: string, file: string) {
  const [w, h, unit] = [1280, 720, 5]
  const bars = upcBars(code)
  const x0 = Math.floor((w - bars.length * unit) / 2)
  const row = Buffer.alloc(w, 235)
  for (let x = 0; x < bars.length * unit; x++) if (bars[Math.floor(x / unit)] === '1') row[x0 + x] = 16
  const blank = Buffer.alloc(w, 235)
  const y = Buffer.concat(Array.from({ length: h }, (_, i) => (i > 230 && i < 490 ? row : blank)))
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc((w * h) / 2, 128)])
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F10:1 Ip A1:1 C420mpeg2\n`), frame, frame]))
}
