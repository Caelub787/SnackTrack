# SnackTrack

A free food and points tracker for the whole family. Scan a barcode, pick how much you ate, and it goes in your diary. It works on phones and computers.

Points are estimates. This app is not medical advice.

## What you need

* A computer with [Node.js](https://nodejs.org) version 22 or newer
* A free GitHub account
* About an hour

You do these steps once, in order. Nothing here needs a card. If a site asks for one, stop and pick its free plan.

## 1. Make the database (Neon)

1. Go to [neon.com](https://neon.com) and sign up for free.
2. Make a new project. Name it `snacktrack` and pick the region closest to you.
3. Press **Connect** and copy the connection string. It starts with `postgresql://`.

Keep it somewhere safe. Anyone who has it can read your data.

## 2. Get the USDA key

1. Go to the [USDA key page](https://fdc.nal.usda.gov/api-key-signup).
2. Type your name and email. The key comes by email.

## 3. Set up emails (Brevo)

Emails are used to confirm addresses and reset passwords.

1. Sign up for free at [brevo.com](https://www.brevo.com).
2. Open **Senders, Domains & Dedicated IPs** in the settings and add your own email as a sender. Brevo sends you a code to confirm it.
3. Open **SMTP & API**, then **API Keys**, and make a new key. Copy it.

You can skip this step for now. The app still works, but "I forgot my password" will not. You also have to confirm the admin account by hand, which step 6 explains.

## 4. Set up the database and load the food

1. Download this project. On GitHub press **Code**, then **Download ZIP**, and open the ZIP. Or use `git clone`.
2. Open a terminal in the project folder. On Windows, open the folder, click the address bar, type `cmd`, and press Enter.
3. Run this and wait for it to finish:

   ```
   npm install
   ```

4. Make a copy of the file `.env.example` and name the copy `.env`. Open it in a text editor and fill in each line. The notes in the file say what goes where.
5. Make the tables:

   ```
   npm run db:migrate
   ```

6. Load the food list from the USDA:

   ```
   npm run import:usda
   ```

   This downloads about 210 MB and loads around 430,000 foods. It took about 5 minutes on a test computer. Sending it to Neon over the internet takes longer, so leave it running and keep the computer awake. If it stops, run it again. It never makes doubles and never touches your own data.

**No computer?** GitHub can load the food for you, and you can skip the steps above.

1. In your repository on GitHub, open **Settings**, then **Secrets and variables**, then **Actions**.
2. Press **New repository secret**. Name it `DATABASE_URL` and paste your Neon connection string.
3. Open the **Actions** tab, pick **Load the food list**, and press **Run workflow**.
4. Wait for the green check mark. If it stops, run it again.

In a hurry? `npm run import:usda -- --basic` loads only basic foods like fruit, meat, and rice. It is much quicker, and you can load the rest later.

Want to try it before going online? Run `npm run dev` and open `http://localhost:5173`.

## 5. Put it online (Render)

1. The project has to be in your own GitHub account. If it is not there yet, make a new private repository on GitHub and push it:

   ```
   git remote add origin https://github.com/YOUR_NAME/YOUR_REPO.git
   git push -u origin main
   ```

2. Sign up for free at [render.com](https://render.com) using your GitHub account.
3. Press **New**, then **Blueprint**, and pick your repository. Render reads the file `render.yaml` and sets up one free web service.
4. Render asks for the values from your `.env` file. Use the same ones. It does not ask for `APP_URL`, because it already knows its own address.
5. Wait until it says **Live**, then open the address. It looks like `https://snacktrack-abcd.onrender.com`.

If you ever use your own domain, add `APP_URL` under **Environment** with that address, so links in emails and invites are right.

The free server goes to sleep after 15 minutes without visitors. The next visit takes about a minute to wake it. Chip keeps you company while you wait.

## 6. Make your family

1. Open the app and sign up with the same email as `ADMIN_EMAIL`.
2. Press the link in the email you get. That turns on the admin page.

   No Brevo? Run this on your computer instead:

   ```
   npm run admin:verify -- you@example.com
   ```

3. Go to **Family**, type a name, and press **Make it**.
4. Press **Invite people**, then **Make an invite**. Send the link, or read them the code. It works for 7 days.
5. For a child or grandparent without a login, press **Add without a login**. You keep their diary for them.
6. Go to **Settings**, then **Goals, diet, and allergies**, to set your points and the foods you avoid.

## 7. Put it on your phone

**iPhone:** open the address in Safari, tap the Share button, then **Add to Home Screen**.

**Android:** open the address in Chrome, tap the three dots, then **Add to Home screen** or **Install app**.

Open it from the new icon. The first time you scan, tap **Allow** for the camera. iPhones forget the answer and ask again each time the app is opened. The scan page has a tip for that.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The first page takes a long time | The free server was asleep. Give it a minute. |
| The camera stays off | The scan page shows the steps for your phone. You can also type the numbers or use a photo. |
| No email comes | Look in spam. Check the sender and key in Brevo. |
| The import stops | Run it again. |
| The database is almost full | The admin page shows the size. The app stops saving new Open Food Facts products before the free limit, and your diary keeps working. |

## For developers

`CLAUDE.md` has the commands, rules, and a map of the code. `DECISIONS.md` says why things are the way they are.

## Reading photos of meals (optional)

This uses Cloudflare Workers AI on their free plan. No card is needed. When the free amount for the day is used up it stops until the next day, and it never charges you.

1. Sign up for free at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up). Stay on the free plan and do not add a card.
2. Open **Workers AI**, then **Use REST API**.
3. Press **Create a Workers AI API Token**, then **Create API Token**, and copy it.
4. Copy the **Account ID** from the same page.
5. In Render, open the app, then **Environment**. Add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`, and save.

The **Meal photo** button shows up on the home page once both are set. Photos are sent to Cloudflare to be read. The app does not save them.

## Google Health and Fitbit (optional)

People can connect their own Google Health account to see steps, sleep, calories burned, and more. Fitbits, Pixel watches, and phones all put their data there.

1. Open [Google Cloud](https://console.cloud.google.com) and make a new project. Do not turn on billing and do not start the free trial. If Google insists on a card, stop there and leave this off.
2. Search for **Google Health API** at the top and press **Enable**.
3. Search for **Google Auth Platform** and press **Get started**. Fill in the app name and your email, and pick **External**.
4. Under **Branding**, add your app's address as the home page and `https://YOUR-APP.onrender.com/privacy` as the privacy page.
5. Under **Data Access**, add the three Google Health scopes that end in `activity_and_fitness.readonly`, `health_metrics_and_measurements.readonly`, and `sleep.readonly`.
6. Under **Clients**, make a client of the type **Web application**. For **Authorized redirect URIs** use `https://YOUR-APP.onrender.com/api/google/callback`, with your own address.
7. In Render, open the app, then **Environment**. Add the client's ID as `GOOGLE_CLIENT_ID` and its secret as `GOOGLE_CLIENT_SECRET`, and save.
8. Under **Audience**, either add each person's email as a test user, or press **Publish app**. While it is in testing, people have to connect again every 7 days.

Google shows a warning that it has not checked the app, and only up to 100 people can connect. Going past that needs a paid review, so do not apply for it.

Once connected, people can set goals for steps, active calories, active minutes, and sleep, and can turn on extra food calories for extra exercise.

The health numbers are never saved, except a weight when someone taps Save on it. Only the key to read them is, and it is locked with `SESSION_SECRET`. If that changes, people have to connect again.

## Where the food data comes from

* [USDA FoodData Central](https://fdc.nal.usda.gov), public domain
* [Open Food Facts](https://world.openfoodfacts.org), under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/)
* Products that people in the app add from the label
