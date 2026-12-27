import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { APP_NAME, APP_VERSION, POINTS_FORMULA as F } from '@shared/config.ts'
import { MEDICAL_TEXT } from '@shared/goals.ts'
import { get } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { OffCredit } from '../food.tsx'
import { Card, Empty, H2, LinkButton, Page } from '../ui.tsx'

export function About() {
  const nav = useNavigate()
  const q = useQuery<{ contactEmail: string | null }>({ queryKey: ['config'], queryFn: () => get('/api/config') })
  return (
    <Page title={`About ${APP_NAME}`} sub={`Version ${APP_VERSION}`} back={() => nav(-1)}>
      <div className="grid gap-4">
        <Card className="flex items-center gap-4">
          <Chip scene="eat" size={130} />
          <p className="font-semibold">
            This is Chip. He is a bag of chips who is always on your side. Tap him anywhere for a surprise.
          </p>
        </Card>
        <Card>
          <H2>Points are estimated</H2>
          <p className="mt-1">The app works out points for the full amount you eat and then rounds to a whole number. It never goes below 0.</p>
          <ul className="mt-2 list-disc pl-5 font-semibold">
            <li>Calories x {F.perCalorie}</li>
            <li>plus saturated fat in grams x {F.perSaturatedFatGram}</li>
            <li>plus total sugar in grams x {F.perSugarGram}</li>
            <li>take away protein in grams x {Math.abs(F.perProteinGram)}</li>
          </ul>
          <p className="mt-2">If you have an official number for a food, you can type it in when you log it.</p>
        </Card>
        <Card className="grid gap-2">
          <H2>Where the food data comes from</H2>
          <OffCredit />
          <p>
            US product and basic food data comes from{' '}
            <a className="text-brand-text font-bold underline" href="https://fdc.nal.usda.gov" target="_blank" rel="noreferrer">
              USDA FoodData Central
            </a>
            , which is in the public domain. Other products were added by people who use this app.
          </p>
          <p>Many product photos come from Open Food Facts too, where people share them under a Creative Commons license. Other photos were taken by people who use this app.</p>
          <p>Meal photos are read by an AI at Cloudflare that names the food and guesses how much there is. The nutrition still comes from the USDA. The app does not save those photos.</p>
          <p>Data can be old or wrong, so the package always comes first. When a value is missing, the app says "not listed".</p>
        </Card>
        <Card className="grid gap-2">
          <H2>Good to know</H2>
          <p>{MEDICAL_TEXT} Please talk to your doctor about weight, allergies, and health.</p>
          <p>The app never says a food is safe. Always check the label if you have an allergy.</p>
          {q.data?.contactEmail && <p>Questions? Write to {q.data.contactEmail}.</p>}
        </Card>
      </div>
    </Page>
  )
}
export function NotFound() {
  return (
    <Page title="">
      <Empty scene="lost" size={230} title="This page fell out of the bag">
        <p>Chip looked everywhere.</p>
        <LinkButton to="/" className="mt-4">
          Back to home
        </LinkButton>
      </Empty>
    </Page>
  )
}
