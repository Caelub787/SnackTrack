import { useQuery } from '@tanstack/react-query'
import { APP_NAME } from '@shared/config.ts'
import { get } from '../api.ts'
import { Card, H2, LinkButton } from '../ui.tsx'

/** Open to everyone, because Google asks for a page like this. */
export function Privacy() {
  const q = useQuery<{ contactEmail: string | null }>({ queryKey: ['config'], queryFn: () => get('/api/config') })
  return (
    <main className="mx-auto grid max-w-2xl gap-4 p-4 pb-10">
      <h1 className="mt-4 text-[26px]">{APP_NAME} and your privacy</h1>
      <Card className="grid gap-2">
        <H2>What this app is</H2>
        <p>{APP_NAME} is a free food tracker for families. It has no ads, and nothing in it is ever sold.</p>
        <p>It saves what you put in: your name, email, goals, food, water, weight, notes, and photos. Your family sees only what you choose to share with them. You can download or delete all of it in Settings.</p>
      </Card>
      <Card className="grid gap-2">
        <H2>Google Health and Fitbit</H2>
        <p>Connecting is your choice. If you do, the app reads your steps, distance, calories burned, active minutes, sleep, resting heart rate, and weight, and shows them to you. It can only read them. It never changes them.</p>
        <p>Those numbers are not saved in our database, except a weight when you tap Save on it, which then joins your other weights here. Your family cannot see them unless you turn that on under What family can see, and you can turn it off again at any time. Weight from Google is never shown to family. Your health numbers are never sold, used for ads, or given to anyone else. The app keeps one locked key so that it can ask Google for the newest numbers when you open it.</p>
        <p>Press Disconnect on the Health page to end this. The key is deleted right away. You can also remove the app from your Google account.</p>
        <p>
          {APP_NAME}'s use of information received from Google APIs will adhere to the{' '}
          <a className="text-brand-text font-bold underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
      </Card>
      {q.data?.contactEmail && <p className="px-1 font-semibold">Questions? Write to {q.data.contactEmail}.</p>}
      <LinkButton to="/" look="soft">
        Open {APP_NAME}
      </LinkButton>
    </main>
  )
}
