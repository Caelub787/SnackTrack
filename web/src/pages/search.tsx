import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { defaultAmount, type Food } from '@shared/nutrition.ts'
import { normalizeBarcode } from '@shared/barcode.ts'
import { errorText, get, post } from '../api.ts'
import { type ListKind, logEntries, mealName, remember, useActive, useFoodList, useRecipes, useTarget, useZeroMap } from '../data.ts'
import { FoodCard, OffCredit, TargetNote } from '../food.tsx'
import { useFindPhotos } from '../photo.tsx'
import { Alert, Button, caught, Choice, Empty, H2, Item, LinkButton, Load, Loading, Page, Stagger, toast } from '../ui.tsx'
import { Icon } from '../icons.tsx'
import { recipeAsFood } from './recipes.tsx'

type Tab = ListKind | 'recipes'
const TABS = [
  { key: 'recent', label: 'Recent' },
  { key: 'favorites', label: 'Favorites' },
  { key: 'mine', label: 'My foods' },
  { key: 'shared', label: 'Shared' },
  { key: 'recipes', label: 'Meals' },
] as const

/** Adds the usual amount in one tap. */
export function useQuickLog() {
  const t = useTarget()
  const zero = useZeroMap()
  return (f: Food) => {
    logEntries(t, [{ name: f.name, brand: f.brand, ref: f.ref, food: f, amount: defaultAmount(f), pointsMode: zero(f) ? 'zero' : 'auto' }])
    caught(f.name)
    toast(`Added to ${t.other ? `${t.name}'s ` : ''}${mealName(t.meal).toLowerCase()}`)
  }
}

/** Finds food by typing. Only our own database is asked while typing. */
export function FoodSearch({ onPick, onAdd, recipes: withRecipes, start = '' }: { onPick?: (f: Food) => void; onAdd?: (f: Food) => void; /** Also lets a recipe or meal be picked. */ recipes?: boolean; /** What to look for first. */ start?: string }) {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(onPick ? start : (params.get('q') ?? ''))
  const [term, setTerm] = useState(q.trim())
  const [tab, setTab] = useState<Tab>('recent')
  const input = useRef<HTMLInputElement>(null)
  const person = useActive()
  const nav = useNavigate()
  useEffect(() => {
    const t = setTimeout(() => {
      setTerm(q.trim())
      if (!onPick) setParams(q.trim() ? { q: q.trim() } : {}, { replace: true })
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])
  const on = term.length >= 2
  const code = /^\d[\d\s]{6,16}\d$/.test(term) ? normalizeBarcode(term.replace(/\s/g, '')) : null
  const found = useQuery<{ foods: Food[] }>({ queryKey: ['search', term], enabled: on && !code?.ok, staleTime: 120_000, queryFn: () => get(`/api/foods/search?q=${encodeURIComponent(term)}`) })
  const [more, setMore] = useState<{ term: string; foods?: Food[]; error?: string; busy?: boolean }>({ term: '' })
  const list = useFoodList(tab === 'recipes' ? 'recent' : tab, person.id, !on && tab !== 'recipes')
  const recipes = useRecipes()
  useFindPhotos(on ? found.data?.foods : list.data?.foods)
  const cards = (foods: Food[]) => (
    <Stagger className="grid gap-3 sm:grid-cols-2">
      {foods.map((f) => (
        <Item key={f.ref} className="flex min-w-0 [&>*]:min-w-0 [&>*]:flex-1">
          <FoodCard food={f} onPick={onPick} onAdd={onAdd} />
        </Item>
      ))}
    </Stagger>
  )
  const askMore = async () => {
    setMore({ term, busy: true })
    try {
      const r = await post<{ foods: Food[] }>('/api/foods/search-more', { q: term })
      r.foods.forEach(remember)
      setMore({ term, foods: r.foods })
    } catch (e) {
      setMore({ term, error: errorText(e) })
    }
  }
  return (
    <>
      <div role="search" className="relative mb-4">
        <Icon name="search" className="text-dim pointer-events-none absolute top-4 left-4" />
        <input ref={input} data-search type="search" aria-label="Food or brand" placeholder="Food or brand" autoComplete="off" enterKeyHint="search" className="field min-h-12 pl-12 text-[18px]" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), setTerm(q.trim()))} />
      </div>
      {on ? (
        code?.ok && !onPick ? (
          <Empty scene="thinking" title="That looks like a barcode">
            <Button className="mt-2" icon="scan" onClick={() => nav(`/scan?code=${term.replace(/\s/g, '')}`)}>
              Look it up
            </Button>
          </Empty>
        ) : (
          <Load q={found} small>
            {(d) => (
              <>
                {d.foods.length ? (
                  cards(d.foods)
                ) : (
                  <Empty scene="shrug" size={140} title="No match here">
                    Try fewer words, or look in Open Food Facts below.
                  </Empty>
                )}
                <div className="mt-6 grid gap-3">
                  {more.term === term && more.foods && (
                    <>
                      <H2>From Open Food Facts</H2>
                      {more.foods.length ? cards(more.foods) : <p className="text-dim font-semibold">They did not have a match either.</p>}
                      <OffCredit />
                    </>
                  )}
                  {more.term === term && more.error && <Alert look="info">{more.error}</Alert>}
                  {more.term === term && more.busy && <Loading small />}
                  {!(more.term === term && (more.foods || more.busy)) && (
                    <Button look="soft" icon="search" onClick={() => void askMore()}>
                      Search more products
                    </Button>
                  )}
                  {!onPick && (
                    <LinkButton to="/add" look="plain" icon="plus" state={{ name: term }}>
                      Add a new food
                    </LinkButton>
                  )}
                </div>
              </>
            )}
          </Load>
        )
      ) : (
        <>
          <div className="-mx-4 mb-4 overflow-x-auto px-4 [scrollbar-width:none]">
            <div className="min-w-[430px]">
              <Choice label="Which foods" value={tab} onChange={setTab} options={onPick && !withRecipes ? TABS.filter((t) => t.key !== 'recipes') : TABS} />
            </div>
          </div>
          {tab === 'recipes' ? (
            <Load q={recipes} small>
              {(all) => (
                <>
                  {all.length ? (
                    cards(all.map(recipeAsFood))
                  ) : (
                    <Empty scene="sign" sign="Cook me!" title="No recipes or meals yet">
                      Save a meal you eat a lot, then add it with one tap.
                    </Empty>
                  )}
                  <LinkButton to="/recipes/new" look="soft" icon="plus" wide className="mt-4">
                    Make one
                  </LinkButton>
                </>
              )}
            </Load>
          ) : (
            <Load q={list} small>
              {(d) =>
                d.foods.length ? (
                  cards(d.foods)
                ) : (
                  <Empty scene={tab === 'favorites' ? 'sign' : 'rummage'} sign="Star it!" title={{ recent: 'Nothing recent yet', favorites: 'No favorites yet', mine: 'No foods of your own yet', shared: 'Nobody has shared a food yet' }[tab]}>
                    {{ recent: 'Foods you log show up here.', favorites: 'Tap the star on a food to keep it here.', mine: 'Foods you add or change show up here.', shared: 'Foods that people add for everyone show up here.' }[tab]}
                  </Empty>
                )
              }
            </Load>
          )}
          {!onPick && tab !== 'recipes' && (
            <LinkButton to="/add" look="plain" icon="plus" wide className="mt-5">
              Add a new food
            </LinkButton>
          )}
        </>
      )}
    </>
  )
}
export function Search() {
  const quick = useQuickLog()
  return (
    <Page title="Find food" wide actions={<LinkButton to="/quick" look="soft" small icon="bolt">Quick add</LinkButton>}>
      <TargetNote />
      <FoodSearch onAdd={quick} />
    </Page>
  )
}
