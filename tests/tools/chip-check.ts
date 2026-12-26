/**
 * Looks for jumps in Chip's animations. It steps through every scene in tiny steps and
 * reports any part that moves too far in one step, any loose chip that pops in or out,
 * and any scene that does not start and end where it should.
 * Use: npx tsx tests/tools/chip-check.ts [scene ...]
 */
import { arms, REST } from '../../web/src/chip/rig.ts'
import { SCENES, type SceneName } from '../../web/src/chip/scenes.ts'

const STEP = 1 / 120
const LIMIT = 14
const names = (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENES)) as SceneName[]
let bad = 0
for (const name of names) {
  const s = SCENES[name]
  const points = (t: number) => {
    const p = s.pose(t)
    const a = arms(p)
    const pr = s.props?.(t) ?? {}
    const out: Record<string, [number, number, number]> = {
      body: [p.x, p.y, 1], turn: [p.rot * 0.6, p.sq * 100, 1], handL: [...a.L.hand, 1], handR: [...a.R.hand, 1], pointL: [a.L.angle * 0.25, 0, 1], pointR: [a.R.angle * 0.25, 0, 1],
      footL: [p.fLx, p.fLy, 1], footR: [p.fRx, p.fRy, 1], grip: [p.gL * 20, p.gR * 20, 1], face: [p.mOpen * 12, p.lidL * 10 + p.lidR * 10, 1],
    }
    pr.chips?.forEach((c, i) => (out[`chip${i}`] = [c.x, c.y, c.s]))
    pr.marks?.forEach((c, i) => (out[`mark${i}`] = [c.x, c.y, c.s]))
    for (const k of ['sign', 'card', 'letter'] as const) if (pr[k]) out[k] = [pr[k]!.x, pr[k]!.y, pr[k]!.s]
    return { out, p, pr }
  }
  const worst: Record<string, [number, number]> = {}
  const notes: string[] = []
  const n = Math.round(s.dur / STEP)
  let before = points(s.loop ? s.dur - STEP : 0)
  for (let i = 0; i <= n; i++) {
    const t = Math.min(s.dur, i * STEP) % (s.loop ? s.dur : Infinity)
    const now = points(t)
    for (const k of new Set([...Object.keys(now.out), ...Object.keys(before.out)])) {
      const a = before.out[k]
      const b = now.out[k]
      const hidden = k.startsWith('chip') && (now.pr.chips?.[Number(k[4])]?.z === 'in' || before.pr.chips?.[Number(k[4])]?.z === 'in')
      if (!a || !b) {
        const size = (a ?? b)![2]
        if (size > 0.12 && !hidden && !k.startsWith('mark')) notes.push(`${k} ${a ? 'vanishes' : 'appears'} at ${t.toFixed(2)} with size ${size.toFixed(2)}`)
        continue
      }
      if (k.startsWith('mark')) continue
      const turn = k.startsWith('point') ? Math.abs(((((b[0] - a[0]) * 4 + 540) % 360) - 180)) * 0.5 : 0
      const d = k.startsWith('point') ? turn : Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.abs(b[2] - a[2]) * 40)
      if (d > (worst[k]?.[0] ?? 0)) worst[k] = [d, t]
    }
    for (const side of ['L', 'R'] as const) if (now.p[`z${side}`] !== before.p[`z${side}`]) notes.push(`arm ${side} goes ${now.p[`z${side}`]} at ${t.toFixed(2)} with the hand at ${now.p[`h${side}x`].toFixed(0)}, ${now.p[`h${side}y`].toFixed(0)}`)
    before = now
  }
  if (!s.loop) {
    for (const at of [0, s.dur]) {
      const p = s.pose(at)
      for (const k of Object.keys(REST) as (keyof typeof REST)[]) {
        const a = p[k]
        const b = REST[k]
        if (typeof a === 'number' && typeof b === 'number' && Math.abs((k === 'rot' ? a % 360 : a) - b) > 0.01) notes.push(`${k} is ${a} at ${at}, rest is ${b}`)
      }
    }
  }
  const jumps = Object.entries(worst).filter(([, v]) => v[0] > LIMIT)
  bad += jumps.length
  console.log(`${jumps.length ? 'JUMP' : 'ok  '} ${name.padEnd(10)} ${jumps.map(([k, v]) => `${k} moves ${v[0].toFixed(1)} at ${v[1].toFixed(2)}`).join(', ')}${notes.length ? `\n       ${notes.join('\n       ')}` : ''}`)
}
process.exit(bad ? 1 : 0)
