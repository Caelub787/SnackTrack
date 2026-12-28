/** Everything a person can show to or hide from their family. Each one is its own switch. */
export const SHARE_KEYS = ['foods', 'points', 'calories', 'nutrients', 'water', 'plan', 'notes', 'past', 'weight', 'goals', 'diet', 'photo', 'move', 'sleep', 'heart'] as const
export type ShareKey = (typeof SHARE_KEYS)[number]
export type Share = Record<ShareKey, boolean>

const fill = (on: boolean) => Object.fromEntries(SHARE_KEYS.map((k) => [k, on])) as Share
export const SHARE_ALL = fill(true)
export const SHARE_NONE = fill(false)
/** Health numbers start hidden. They only show when the person turns them on. */
export const SHARE_START: Share = { ...SHARE_ALL, move: false, sleep: false, heart: false }

export const readShare = (saved: Partial<Share>): Share => ({ ...SHARE_START, ...saved })

export const FOOD_NUMBERS = ['points', 'calories', 'nutrients'] as const
/** Which part of Google Health each number belongs to. Weight from Google is never sent to family. */
export const HEALTH_SHARE = { steps: 'move', burned: 'move', active: 'move', zoneMinutes: 'move', km: 'move', sleepMinutes: 'sleep', restingHeart: 'heart' } as const
/** Any of these is enough to have something to show on a day. */
export const DAY_KEYS = ['foods', 'points', 'calories', 'nutrients', 'water', 'plan', 'notes', 'move', 'sleep', 'heart'] as const
/** Changing the numbers of a food needs all of them, so a hidden one is never wiped by mistake. */
export const seesNumbers = (a: Share) => FOOD_NUMBERS.every((k) => a[k])
