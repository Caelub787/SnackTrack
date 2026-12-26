import { motion } from 'motion/react'
import { type CSSProperties, useEffect, useState } from 'react'
import { APP_NAME } from '@shared/config.ts'
import { Chip } from './chip/Chip.tsx'
import type { SceneName } from './chip/scenes.ts'
import { SPLASH_BITS, SPLASH_LINE, SPLASH_WAKE } from './chip/splash.ts'
import { time } from './motion.ts'
import { JOKES } from './ui.tsx'

const SHOW: SceneName[] = ['eat', 'juggle', 'dance', 'chase']

/**
 * The opening screen while we wait for the server. It is the same screen the page drew before
 * the app loaded, now with the live Chip, and it lifts away like a curtain when the app is ready.
 */
export function Boot() {
  // The page's own clock, so the bar and the floating chips carry on from where the page had them.
  const [clock] = useState(() => ({ '--t': `${(-performance.now() / 1000).toFixed(2)}s` }) as CSSProperties)
  const [ms, setMs] = useState(0)
  useEffect(() => {
    const t0 = Date.now()
    const t = setInterval(() => setMs(Date.now() - t0), 400)
    return () => clearInterval(t)
  }, [])
  const scene = ms < 1600 ? 'wave' : SHOW[Math.floor((ms - 1600) / time.sceneMs) % SHOW.length]!
  const joke = Math.floor((ms - time.messageMs) / time.messageMs)
  return (
    <motion.div className="splash live" role="status" style={clock} exit={{ y: '-100%' }} transition={{ duration: 0.45, ease: [0.6, 0, 0.3, 1] }}>
      <i className="sp-glow" />
      <div className="sp-bits">
        {SPLASH_BITS.map(([x, d, w, s]) => (
          <i key={x} style={{ left: `${x}%`, '--d': `${d}s`, '--w': `${w}s`, '--s': s } as CSSProperties} />
        ))}
      </div>
      <div className="sp-chip">
        <Chip scene={scene} size={210} tappable={false} />
      </div>
      <b className="sp-word" aria-hidden="true">
        {[...APP_NAME].map((c, i) => (
          <span key={i} style={{ '--i': i } as CSSProperties}>
            {c}
          </span>
        ))}
      </b>
      <span className="sp-line">{joke < 0 ? SPLASH_LINE : JOKES[joke % JOKES.length]}</span>
      <div className="sp-bar">
        <i />
      </div>
      <p className="sp-wake">{SPLASH_WAKE}</p>
    </motion.div>
  )
}
