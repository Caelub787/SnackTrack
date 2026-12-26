import { useState } from 'react'
import { Chip } from '../chip/Chip.tsx'
import { faces, type SceneName, SCENES } from '../chip/scenes.ts'
import { Card, caught, Choice, H2, Loading, Page, party, Button } from '../ui.tsx'

/** Hidden page with every pose, expression, and scene. */
export function ChipPage() {
  const [mode, setMode] = useState<'live' | 'still' | 'frames'>('live')
  const names = Object.keys(SCENES) as SceneName[]
  const scenes = names.filter((n) => !(n in faces))
  const grid = (list: SceneName[]) => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {list.map((n) => (
        <Card key={n} className="grid place-items-center overflow-hidden">
          {mode === 'frames' ? (
            <div className="grid grid-cols-2">
              {[0.1, 0.35, 0.6, 0.85].map((k) => (
                <Chip key={k} scene={n} size={78} freezeAt={SCENES[n].dur * k} tappable={false} signText="Hello!" />
              ))}
            </div>
          ) : (
            <Chip key={mode} scene={n} size={150} freezeAt={mode === 'still' ? SCENES[n].still : undefined} signText="Hello!" />
          )}
          <p className="font-bold">{n}</p>
        </Card>
      ))}
    </div>
  )
  return (
    <Page wide title="Chip" sub={`${names.length} scenes and expressions`}>
      <div className="mb-4 max-w-sm">
        <Choice label="Mode" value={mode} onChange={setMode} options={[{ key: 'live', label: 'Moving' }, { key: 'still', label: 'Still' }, { key: 'frames', label: 'Moments' }]} />
      </div>
      <H2 className="mb-2">Expressions</H2>
      {grid(Object.keys(faces) as SceneName[])}
      <H2 className="mt-6 mb-2">Scenes</H2>
      {grid(scenes)}
      <H2 className="mt-6 mb-2">In the app</H2>
      <div className="flex flex-wrap gap-2">
        <Button look="soft" onClick={() => caught('A chip')}>
          Catch
        </Button>
        <Button look="soft" onClick={() => party('Hooray!')}>
          Party
        </Button>
      </div>
      <Loading />
    </Page>
  )
}
