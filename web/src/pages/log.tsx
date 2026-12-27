import { prettyDate } from '@shared/dates.ts'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { mealName, target, useFoodList, useMe, useTarget } from '../data.ts'
import { FoodCard, MealPicker } from '../food.tsx'
import { Icon, type IconName } from '../icons.tsx'
import { squish } from '../motion.ts'
import { Card, cx, H2, Item, Page, Stagger } from '../ui.tsx'
import { useQuickLog } from './search.tsx'

/** The middle button. Pick the meal, then how to add. */
export function LogPage() {
  const t = useTarget()
  const me = useMe()
  const add = useQuickLog()
  const recent = useFoodList('recent', t.personId).data?.foods.slice(0, 5) ?? []
  const where = [t.other && `${t.name}'s diary`, t.date !== t.today && prettyDate(t.date, t.today)].filter(Boolean).join(', ')
  return (
    <Page title="Add food" sub={where ? `This goes to ${where}.` : 'Pick a meal, then how to add it.'}>
      <Stagger className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Item>
          <Card className="grid gap-3">
            <H2>Which meal?</H2>
            <MealPicker value={t.meal} onChange={(meal) => target.set({ ...target.get(), meal })} />
          </Card>
        </Item>
        <Item className="grid grid-cols-2 gap-3">
          <Way to="/scan" icon="scan" title="Scan" text="Read a barcode" main wide={!me.aiReady} />
          {me.aiReady && <Way to="/plate" icon="photo" title="Meal photo" text="Guess what is on a plate" main />}
          <Way to="/search" icon="search" title="Search" text="Find it by name" />
          <Way to="/quick" icon="bolt" title="Quick add" text="Just type the numbers" />
          <Way to="/recipes" icon="recipe" title="Recipes" text="Your saved meals" />
          <Way to="/add" icon="plus" title="New food" text="Copy it from a label" />
        </Item>
        {recent.length > 0 && (
          <Item>
            <H2 className="mb-2 px-1">Add again to {mealName(t.meal).toLowerCase()}</H2>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
              {recent.map((f) => (
                <FoodCard key={f.ref} food={f} onAdd={add} />
              ))}
            </div>
          </Item>
        )}
      </Stagger>
    </Page>
  )
}

function Way({ to, icon, title, text, main, wide }: { to: string; icon: IconName; title: string; text: string; main?: boolean; wide?: boolean }): ReactNode {
  const nav = useNavigate()
  return (
    <motion.a
      {...squish}
      href={to}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey) return
        e.preventDefault()
        nav(to)
      }}
      className={cx('flex flex-col gap-2 rounded-[18px] p-4', main ? 'bg-brand text-white' : 'bg-brand-soft text-brand-text', wide && 'col-span-2')}
    >
      <Icon name={icon} size={30} />
      <span>
        <span className="num block text-[18px]">{title}</span>
        <span className="block text-[14px] leading-snug font-semibold opacity-90">{text}</span>
      </span>
    </motion.a>
  )
}
