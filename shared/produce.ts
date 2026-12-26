/** Decides if a basic USDA food is a plain fruit or non starchy vegetable. */
const PROCESSED =
  /\b(?:juice|dried|dehydrated|syrup|sweetened|sugar|candied|fried|breaded|sauce|cream|cheese|butter|pie|jam|jelly|nectar|frozen concentrate|concentrate|powder|au gratin|scalloped|with (?:salt|added|cheese|sauce|meat)|chips|oil|pickle|olives?|avocado|canned.*heavy|paste|puree.*sugar|souffle|salad|dressing|fritter|puffs|soup|glazed|beverage|drink)/i
const STARCHY =
  /\b(?:potato|corn\b|peas?\b(?!pers)|yam\b|cassava|plantain|taro|beans?, (?:lima|kidney|navy|pinto|black|fava|mature)|lima|lentil|cowpea|succotash|hominy|parsnip|breadfruit|soybean|edamame|chickpea|sweetpotato|malanga|yautia|arrowroot|waterchestnut|water chestnut|burdock|lotus root)/i
const STARCHY_OK = /snow|snap|edible.podded|sugar snap/i

export function isZeroByDefault(category: string | null | undefined, name: string): boolean {
  if (!category) return false
  const fruit = /^fruits/i.test(category)
  const veg = /^vegetables/i.test(category)
  if (!fruit && !veg) return false
  const plain = name.replace(/without (?:added )?(?:salt|sugar)|unsweetened|no sugar added|without sugar/gi, ' ')
  if (PROCESSED.test(plain)) return false
  return !(STARCHY.test(plain) && !STARCHY_OK.test(plain))
}
