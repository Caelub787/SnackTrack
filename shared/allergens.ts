/** Allergens and simple diet conflicts, found in label data and ingredient text. */
export const ALLERGENS = [
  { key: 'milk', label: 'Milk' },
  { key: 'eggs', label: 'Eggs' },
  { key: 'fish', label: 'Fish' },
  { key: 'shellfish', label: 'Shellfish' },
  { key: 'tree_nuts', label: 'Tree nuts' },
  { key: 'peanuts', label: 'Peanuts' },
  { key: 'wheat', label: 'Wheat' },
  { key: 'gluten', label: 'Gluten' },
  { key: 'soy', label: 'Soy' },
  { key: 'sesame', label: 'Sesame' },
] as const
export type AllergenKey = (typeof ALLERGENS)[number]['key']
export const allergenLabel = (key: string) => ALLERGENS.find((a) => a.key === key)?.label ?? key

const FISH = 'fish|salmon|tuna|cod|anchov(?:y|ies)|tilapia|pollock|haddock|halibut|trout|sardines?|mackerel|herring|bass|catfish|swordfish|mahi|surimi'
const SHELLFISH = 'shellfish|shrimps?|prawns?|crabs?|lobsters?|crayfish|crawfish|clams?|oysters?|mussels?|scallops?|squid|calamari|octopus|krill|cuttlefish'
const TREE_NUTS =
  'tree nuts?|almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|filberts?|macadamias?|brazil nuts?|pine nuts?|chestnuts?|praline|marzipan|gianduja|nut (?:butter|paste|milk)'
const DAIRY =
  'milk|milkfat|buttermilk|butter|butterfat|butter ?oil|cream|cheese|cheddar|parmesan|mozzarella|romano|ricotta|yogurt|yoghurt|whey|casein|caseinate|sodium caseinate|lactose|ghee|curds?|kefir|lactalbumin|half and half|dulce de leche'
const MEAT =
  'beef|pork|chicken|turkey|bacon|ham|sausage|pepperoni|salami|veal|lamb|mutton|duck|goose|venison|bison|prosciutto|chorizo|lard|tallow|suet|gelatin|gelatine|bone broth|collagen|meat|poultry|rennet'
const PORK = 'pork|bacon|ham|lard|prosciutto|chorizo|pepperoni|salami'

const TERMS: Record<string, string> = {
  milk: DAIRY,
  eggs: 'eggs?|egg whites?|egg yolks?|albumen|albumin|ovalbumin|mayonnaise|meringue',
  fish: FISH,
  shellfish: SHELLFISH,
  tree_nuts: TREE_NUTS,
  peanuts: 'peanuts?|groundnuts?|arachis',
  wheat: 'wheat|semolina|durum|farina|spelt|farro|einkorn|emmer|kamut|triticale|seitan|graham flour|couscous|bulgur|enriched flour|all purpose flour|bread crumbs?|breadcrumbs?',
  gluten:
    'gluten|wheat|semolina|durum|farina|spelt|farro|einkorn|emmer|kamut|triticale|seitan|graham flour|couscous|bulgur|enriched flour|all purpose flour|bread crumbs?|breadcrumbs?|barley|rye|malt|malted barley|malt extract|brewer\'?s yeast',
  soy: 'soy|soya|soybeans?|soy lecithin|tofu|edamame|tempeh|miso|tamari|textured vegetable protein',
  sesame: 'sesame|tahini|benne|gingelly',
}

/** Words that look like an allergen but are not one. They are taken out before matching. */
const NOT_A_MATCH: Record<string, RegExp> = {
  milk: /\b(?:coconut|almond|soy|oat|rice|cashew|hemp|nut|pea|macadamia)\s?(?:milk|cream|butter|yogurt|cheese)\b|\b(?:peanut|cocoa|shea|apple|sunflower(?: seed)?|seed|cookie|nut|mango|body)\s?butters?\b|\bcream of tartar\b|\bcream of (?:wheat|rice|coconut)\b|\bcreamed corn\b|\bbutter(?:nut|scotch| beans?| lettuce)\b|\blactic acid\b|\b(?:non ?dairy|dairy free|vegan)\s\w+\b|\bmilk ?thistle\b/gi,
  eggs: /\beggplants?\b|\begg ?free\b|\beggless\b|\bvegan (?:mayonnaise|eggs?)\b/gi,
  fish: /\bfish ?free\b|\bcod(?:e|ex)\b|\bbass ?wood\b/gi,
  shellfish: /\bcrab ?apples?\b|\bshellfish ?free\b|\boyster (?:mushrooms?|crackers?)\b/gi,
  tree_nuts: /\bwater chestnuts?\b|\b(?:tree )?nut ?free\b|\bcoconut (?:milk|butter)\b/gi,
  peanuts: /\bpeanut ?free\b/gi,
  wheat: /\bbuckwheat\b|\b(?:wheat|gluten) ?free\b|\b(?:rice|corn|gluten free) (?:bread ?crumbs?)\b/gi,
  gluten: /\bbuckwheat\b|\b(?:wheat|gluten) ?free\b|\bcorn gluten\b|\bmalt(?:odextrin|ose|itol|ic)\b|\b(?:rice|corn|gluten free) (?:bread ?crumbs?)\b/gi,
  soy: /\bsoy ?free\b/gi,
  sesame: /\bsesame ?free\b/gi,
}

/** "May contain" text is a different kind of warning, so it is read on its own. */
function splitMayContain(text: string): { main: string; may: string } {
  const may: string[] = []
  const main = text.replace(
    /\b(?:may (?:also )?contain|(?:made|produced|processed|manufactured|packaged)[^.;]*?(?:facility|equipment|line)s?[^.;]*?(?:process|handle|contain|use|with)\w*)[^.;]*/gi,
    (m) => {
      may.push(m)
      return ' '
    },
  )
  return { main, may: may.join(' ') }
}

const cache = new Map<string, RegExp>()
function termRegex(key: string): RegExp {
  let r = cache.get(key)
  if (!r) cache.set(key, (r = new RegExp(`\\b(?:${TERMS[key]})\\b`, 'i')))
  return r
}
const clean = (s: string) => s.toLowerCase().replace(/[-_*/]/g, ' ').replace(/\s+/g, ' ')

function hasTerm(text: string, key: string): boolean {
  const no = NOT_A_MATCH[key]
  return termRegex(key).test(no ? text.replace(no, ' ') : text)
}

const OFF_TAGS: Record<string, AllergenKey[]> = {
  'en:milk': ['milk'],
  'en:eggs': ['eggs'],
  'en:fish': ['fish'],
  'en:crustaceans': ['shellfish'],
  'en:molluscs': ['shellfish'],
  'en:nuts': ['tree_nuts'],
  'en:peanuts': ['peanuts'],
  'en:gluten': ['gluten'],
  'en:wheat': ['wheat', 'gluten'],
  'en:soybeans': ['soy'],
  'en:sesame-seeds': ['sesame'],
}
export const allergensFromOffTags = (tags: unknown): string[] =>
  Array.isArray(tags) ? [...new Set(tags.flatMap((t) => OFF_TAGS[String(t)] ?? []))] : []

export interface FoodWarning {
  key: string
  text: string
  level: 'contains' | 'may' | 'diet'
}
export interface WarningResult {
  /** 'none_found' still never means that the food is safe. */
  status: 'warnings' | 'no_info' | 'none_found'
  warnings: FoodWarning[]
  message: string | null
}

export interface Restrictions {
  allergens: string[]
  customIngredients: string[]
  diet: string
}

export const NO_INFO_TEXT = 'No ingredient info, check the package'
export const NONE_FOUND_TEXT = 'No match found, always check the label'

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function checkFood(
  food: { name: string; ingredients: string | null; allergens: string[] | null; /** Added sugar in one serving, in grams. */ addedSugar?: number | null },
  r: Restrictions,
): WarningResult {
  const listed = food.allergens ?? []
  const hasInfo = !!food.ingredients?.trim() || listed.length > 0
  const { main, may } = splitMayContain(clean(food.ingredients ?? ''))
  // The name is used too, so "Peanut Butter" still warns when there is no ingredient list.
  const name = clean(food.name)
  const warnings: FoodWarning[] = []

  for (const key of r.allergens) {
    if (!(key in TERMS)) continue
    const label = allergenLabel(key).toLowerCase()
    const related = key === 'gluten' && listed.includes('wheat')
    if (listed.includes(key) || related || hasTerm(main, key) || hasTerm(name, key))
      warnings.push({ key, text: `Contains ${label}`, level: 'contains' })
    else if (may && hasTerm(may, key)) warnings.push({ key, text: `May contain ${label}`, level: 'may' })
  }
  for (const raw of r.customIngredients) {
    const term = clean(raw).trim()
    if (!term) continue
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(term)}(?:e?s)?(?=$|[^a-z0-9])`, 'i')
    if (re.test(main) || re.test(name)) warnings.push({ key: `custom:${term}`, text: `Contains ${raw.trim()}`, level: 'contains' })
    else if (re.test(may)) warnings.push({ key: `custom:${term}`, text: `May contain ${raw.trim()}`, level: 'may' })
  }

  const test = (re: string) => new RegExp(`\\b(?:${re})\\b`, 'i')
  const plant = /\b(?:vegan|vegetarian|plant based|meatless|meat ?free|imitation|veggie)\s+\w+\b|\bcoconut meat\b|\bmicrobial rennet\b|\bvegetable rennet\b/gi
  const body = `${name}. ${main}`.replace(plant, ' ')
  const meat = test(MEAT).test(body)
  const sea = listed.includes('fish') || listed.includes('shellfish') || hasTerm(body, 'fish') || hasTerm(body, 'shellfish')
  const dairyOrEgg = listed.includes('milk') || listed.includes('eggs') || hasTerm(body, 'milk') || hasTerm(body, 'eggs')
  const diet = (text: string) => warnings.push({ key: `diet:${r.diet}`, text, level: 'diet' })
  switch (r.diet) {
    case 'vegetarian':
      if (meat || sea) diet('May not be vegetarian')
      break
    case 'pescatarian':
      if (meat) diet('May have meat in it')
      break
    case 'vegan':
      if (meat || sea || dairyOrEgg || /\bhoney\b/i.test(body)) diet('May not be vegan')
      break
    case 'gluten_free':
      if ((listed.includes('gluten') || listed.includes('wheat') || hasTerm(body, 'gluten')) && !warnings.some((w) => w.key === 'gluten'))
        diet('Contains gluten')
      break
    case 'dairy_free':
      if ((listed.includes('milk') || hasTerm(body, 'milk')) && !warnings.some((w) => w.key === 'milk')) diet('Contains dairy')
      break
    case 'diabetic':
      // US labels call 20% of the daily value or more "high", which is 10 g. A missing value says nothing.
      if ((food.addedSugar ?? 0) >= 10) diet('High in added sugar')
      break
    case 'halal':
      if (test(`${PORK}|alcohol|wine|beer|rum|gelatin`).test(body.replace(/\b(?:sugar alcohols?|turkey (?:ham|bacon)|beef bacon|wine vinegar)\b/gi, ' ')))
        diet('May not be halal')
      break
    case 'kosher':
      if (test(PORK).test(body.replace(/\b(?:turkey (?:ham|bacon)|beef bacon)\b/gi, ' ')) || listed.includes('shellfish') || hasTerm(body, 'shellfish') || (meat && (listed.includes('milk') || hasTerm(body, 'milk'))))
        diet('May not be kosher')
      break
  }

  const cares = r.allergens.length > 0 || r.customIngredients.length > 0 || !['none', 'custom', ''].includes(r.diet)
  if (warnings.length) return { status: 'warnings', warnings, message: hasInfo ? null : NO_INFO_TEXT }
  if (!hasInfo) return { status: 'no_info', warnings, message: NO_INFO_TEXT }
  return { status: 'none_found', warnings, message: cares ? NONE_FOUND_TEXT : null }
}
