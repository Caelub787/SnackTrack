/** One page with every Chip animation, for looking at them outside the app. Built by gallery.mjs. */
import { type ReactNode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Chip } from '../../web/src/chip/Chip.tsx'
import { VIEW } from '../../web/src/chip/ChipSvg.tsx'
import { COLORS, TURQUOISE } from '../../web/src/chip/rig.ts'
import { PEEK_EDGE, type SceneName } from '../../web/src/chip/scenes.ts'

type Row = [SceneName, string, string]
const GROUPS: [string, string, Row[]][] = [
  ['Loading', 'The first one is his signature move. Long waits go through all five.', [['eat', 'Eats a chip', 'Signature move'], ['chase', 'Chases a chip', 'Long waits'], ['juggle', 'Juggles', 'Long waits'], ['dance', 'Dances', 'Long waits, goals reached'], ['nap', 'Takes a nap', 'Long waits, empty screens']]],
  ['Around the app', 'What he does on each screen.', [['idle', 'Hangs out', 'Corner on a computer'], ['wave', 'Says hi', 'Sign in'], ['sign', 'Holds a sign', 'Sign up, empty lists'], ['peek', 'Peeks over', 'Top of the scan frame'], ['cheer', 'Cheers', 'Barcode found'], ['shrug', 'Shrugs', 'Barcode not found'], ['catch', 'Catches food', 'Food logged'], ['rummage', 'Looks in his bag', 'Empty screens'], ['invite', 'Brings an invite', 'Family'], ['cord', 'Unplugged', 'No connection'], ['tangled', 'Tangled up', 'Something broke'], ['lost', 'Lost', 'Page not found']]],
  ['When you tap him', 'He picks one at random. The last three are rare surprises.', [['giggle', 'Giggles', 'Tap'], ['wink', 'Winks', 'Tap'], ['spin', 'Does a flip', 'Tap'], ['flex', 'Flexes', 'Tap'], ['sneeze', 'Sneezes', 'Rare'], ['peekaboo', 'Peekaboo', 'Rare'], ['moonwalk', 'Moonwalks', 'Rare']]],
  ['Faces', 'Expressions used in small spots.', [['happy', 'Happy', ''], ['excited', 'Excited', ''], ['hungry', 'Hungry', ''], ['chewing', 'Chewing', ''], ['thinking', 'Thinking', ''], ['surprised', 'Surprised', ''], ['confused', 'Confused', ''], ['sleepy', 'Sleepy', ''], ['proud', 'Proud', ''], ['oops', 'Oops', '']]],
]
/** The colors he can wear. The second set also recolors the buttons, to show how the app would follow. */
const LOOKS = { Purple: { chip: {}, main: '#6a35d9', edge: '#4a1fa6' }, Turquoise: { chip: TURQUOISE, main: '#0e8f84', edge: '#086a62' } }
type Look = keyof typeof LOOKS
function wear(look: Look) {
  const root = document.documentElement.style
  for (const k of Object.keys(COLORS)) root.removeProperty(`--chip-${k}`)
  for (const [k, v] of Object.entries(LOOKS[look].chip)) root.setProperty(`--chip-${k}`, v)
  root.setProperty('--main', LOOKS[look].main)
  root.setProperty('--edge', LOOKS[look].edge)
}

/** Plays the scenes that end over and over, with a short rest. */
function Again({ scene, size }: { scene: SceneName; size: number }) {
  const [n, setN] = useState(0)
  const chip = <Chip key={`${scene}${n}`} scene={scene} size={size} signText="Hello!" tappable={false} onDone={() => setTimeout(() => setN((x) => x + 1), 700)} />
  if (scene !== 'peek') return chip
  // In the app he looks over the top of the camera frame, so the frame hides the rest of him here too.
  return <div style={{ height: (size * (PEEK_EDGE + 14 - VIEW.y)) / VIEW.w, overflow: 'hidden', borderBottom: '5px solid var(--main)', padding: '0 12px', marginBottom: size * 0.2 }}>{chip}</div>
}
function Gallery(): ReactNode {
  const all = GROUPS.flatMap((g) => g[2])
  const [on, setOn] = useState<SceneName>('eat')
  const [size, setSize] = useState(0)
  const [look, setLook] = useState<Look>('Purple')
  useEffect(() => wear(look), [look])
  useEffect(() => {
    const fit = () => setSize(Math.min(400, window.innerWidth * 0.7))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  const at = all.findIndex((r) => r[0] === on)
  const go = (d: number) => setOn(all[(at + d + all.length) % all.length]![0])
  const cur = all[at]!
  return (
    <>
      <header>
        <img src={LOGO} alt="The still logo" width={52} height={52} />
        <h1>Meet Chip</h1>
        <p>Tap any animation below to see it big.</p>
        <div className="looks" role="group" aria-label="Color">
          {(Object.keys(LOOKS) as Look[]).map((l) => (
            <button key={l} aria-pressed={l === look} onClick={() => setLook(l)}>
              <i style={{ background: l === 'Purple' ? COLORS.bag : TURQUOISE.bag }} />
              {l}
            </button>
          ))}
        </div>
      </header>
      <section className="stage" aria-label="Big view">
        <div className="big">{size > 0 && <Again scene={on} size={size} />}</div>
        <div className="bar">
          <button onClick={() => go(-1)}>Back</button>
          <div>
            <b>{cur[1]}</b>
            <span>{cur[2] || 'Expression'}</span>
          </div>
          <button onClick={() => go(1)}>Next</button>
        </div>
      </section>
      {matchMedia('(prefers-reduced-motion: reduce)').matches && <p className="note">Your device has reduce motion turned on, so Chip holds still here. Turn that off to see him move.</p>}
      <main>
        {GROUPS.map(([title, sub, rows]) => (
          <section key={title}>
            <h2>{title}</h2>
            <p>{sub}</p>
            <div className="grid">
              {rows.map(([s, name, where]) => (
                <button key={s} aria-pressed={s === on} onClick={() => (setOn(s), window.scrollTo({ top: 0, behavior: 'smooth' }))}>
                  <Again scene={s} size={132} />
                  <b>{name}</b>
                  {where && <span>{where}</span>}
                </button>
              ))}
            </div>
          </section>
        ))}
        <section>
          <h2>The still logo</h2>
          <p>Used for the browser tab and the home screen icon. It has to read well when tiny.</p>
          <div className="logos">
            {[128, 64, 32, 16].map((n) => (
              <figure key={n}>
                <img src={LOGO} alt="" width={n} height={n} />
                <figcaption>{n} px</figcaption>
              </figure>
            ))}
          </div>
        </section>
      </main>
    </>
  )
}
declare const LOGO: string
createRoot(document.getElementById('root')!).render(<Gallery />)
