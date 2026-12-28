# SnackTrack

A free family food and points tracker. One Fastify service serves the API and the built React app. Postgres on Neon. Everything must stay on free plans.

## Rules that never change

1. Everything runs on free plans. No paid service, no trial, nothing that needs a card.
2. One free Render web service. One Neon Postgres project. Nothing is ever stored on Render's disk.
3. Phone first, installed as a PWA. It must also look good on a computer.
4. Never invent nutrition numbers. A missing value is `null` and shows "not listed". Never show a missing value as 0.
5. Secrets live in environment variables only. Never commit them and never send them to the browser.
6. The health check never touches the database. Never poll the database. Never build a pinger.
7. Never log passwords, tokens, weights, or diary details. `error_log` holds the route and error type only.
8. Never use the Weight Watchers or WW name, logo, colors, or text in the app. Points are called "Points" and labeled "estimated".
9. Never say a food is safe. When nothing matches, say "No match found, always check the label".
10. Kind wording only. Chip is never sad, angry, or disappointed about food, weight, or going over a goal. No streaks that punish.
11. No weight targets or calorie cuts for anyone under 18. The server enforces this. Pregnant or breastfeeding adults can set any goal, but the app's own suggestion adds the extra calories, never cuts while pregnant, and never goes under 1800.
12. USDA rows, Open Food Facts rows, and our own rows stay in separate tables. Never blend them (ODbL).
13. A failed lookup is not "not found". Never save it as not found.
14. App text is short and plain, and does not use dashes to join words.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API on 3000 and the web app on 5173 |
| `npm run check` | Type check, lint, and unit and API tests |
| `npm run test:e2e` | Playwright flows. Needs `npm run build` first |
| `npm run build` then `npm start` | Production build and start |
| `npm run db:generate` | Make a migration after changing `server/db/schema.ts` |
| `npm run db:migrate` | Run migrations on `DATABASE_URL` |
| `npm run db:seed` | Add a few basic USDA foods so search works before the import |
| `npm run import:usda` | Load USDA data. Run from a computer or the `import-food.yml` GitHub workflow, never on Render |
| `npm run admin:verify -- you@example.com` | Confirm an email without Brevo |

Tests need `TEST_DATABASE_URL` (default `postgres://postgres@localhost:5544/snacktrack_test`) and `E2E_DATABASE_URL` (same server, `snacktrack_e2e`). They wipe those databases. `tests/e2e/server.ts` runs the real app with stand ins for outside services.

## Map

- `shared/` logic used by both sides. `config.ts` has the app name and the points formula numbers.
  - `nutrition.ts` nutrients, basis, amounts, unit conversion, sanity checks
  - `points.ts`, `barcode.ts`, `allergens.ts`, `goals.ts`, `dates.ts`, `produce.ts`
- `server/` `app.ts` builds the API. `lib/access.ts` is the only place that decides who can see a person, and what is taken out before family gets it. `food/lookup.ts` has the lookup order. `food/plate.ts` reads meal photos with Cloudflare Workers AI (free plan only) and matches them to USDA foods. The AI never gives nutrition numbers, and the photo is never saved or logged.
- `web/src/` the React app. `motion.ts` holds every spring and timing. `chip/` holds the mascot. `offline.ts` holds the queue for entries made offline.
- `server/health/google.ts` reads Google Health (Fitbit too) when someone opens the app. The numbers are never put in the database, and family only sees the kinds the person turned on (all off at first). `shared/health.ts` has the goals for moving and the extra food calories, and `withHealth` in `web/src/pages/health.tsx` adds both to a day.
- `scripts/` importer, seed, migrate, icons. `npm run icons` draws the logo and every icon from the real Chip. `tests/tools/gallery.mjs` builds one page with every Chip animation. `tests/tools/chip-check.ts` finds jumps in his animations, run it after changing a scene. `tests/tools/chip-sheet.tsx` makes still pictures of any scene.

## Database design

- `users` have a login. `people` have a diary. A person belongs to a user (`user_id`) or is looked after by one (`managed_by`), never both.
- `people.share`: what family can see, one switch for each thing. The list and the starting choices are in `shared/sharing.ts`. When you send something new about a person, give it a switch, take it out in `access.ts`, and add it to `tests/api/sharing.test.ts`.
- `health_links`: a Google Health connection. The token is locked with `server/lib/secret.ts`.
- `goals` one row per person. `families`, `family_members` (by person), `family_invites`.
- `usda_foods`: `nutrients` is a `real[]` in the order of `NUTRIENTS`. Always per 100 g, or per 100 ml when `per_ml`. Branded rows are found by barcode.
- `off_foods`: saved Open Food Facts rows. `server_checked` is false when a browser sent the values.
- `products` and `product_versions`: shared products and fixes. A fix of an Open Food Facts row stores only the changed groups.
- `private_foods`: "Only change mine".
- `off_photos`: the link to a product's front picture on Open Food Facts. The picture itself loads from their site. A row with no link means they have none.
- `person_photos`: profile pictures, only for the person and their family. `people.photo_at` is null when there is none, and makes the link change.
- `user_photos`: small JPEGs that people took, made small on the phone first. One per barcode (`gtin:<14 digits>`), or per food ref when there is no barcode. A private food's photo is only for its owner.
- `entries`: the diary. Each one holds a copy of the food, so product edits never change old days. The id is made on the phone, so a resend cannot add it twice.
- `plans`: food planned for a day. It never counts. Adding it makes an entry with `plan_id`, and while that entry is in the diary the plan is "done". Removing the entry brings the plan back.
- `groceries`: only things typed by hand, and ticks. The list itself is worked out from `plans` and `recipes` in `shared/groceries.ts`.
- Food refs look like `usda:<gtin14 or fdc id>`, `off:<gtin14>`, `shared:<uuid>`, `mine:<uuid>`, `recipe:<uuid>`.
- Barcodes are always stored as 14 digits padded with zeros.
