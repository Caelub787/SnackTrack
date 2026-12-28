# Decisions

Small choices made while building, and why.

## Services and limits (checked December 26, 2026)

1. **Render free:** sleeps after 15 minutes, takes up to a minute to wake, 750 hours a month shared by the whole workspace, SMTP ports 25, 465, and 587 blocked. This matches the plan.
2. **Neon free:** 1 GB per project, 100 compute hours a month, 5 GB transfer, sleeps after 5 minutes. This matches the plan.
3. **Brevo free:** 300 emails a day. `POST https://api.brevo.com/v3/smtp/email` with an `api-key` header.
4. **Open Food Facts:** current version is v3.6, 15 product reads and 10 searches a minute for each IP address. v3 has no search, so "Search more products" uses their older search page, which is the only full text search on the main site.
5. Open Food Facts changed its nutrition format in v3.5. The app reads the new format first and the old one as a backup. Values marked `estimate`, and energy that their system calculated (marked `~`), are left out because we only show numbers from a label or a lab.

## Data

6. The importer uses the USDA JSON files and not CSV. Each JSON record is complete, so it can be read one record at a time with no joins and little memory.
7. The importer reads the branded file twice. The first pass finds the newest record for each barcode. The second pass writes only those. This keeps the database from growing with old rows that are replaced.
8. USDA branded rows with a barcode that fails the check digit are skipped, since nobody could scan them.
9. Branded foods are known by barcode (`usda:<barcode>`) because USDA gives a product a new id with each update.
10. Search uses Postgres full text search with prefix matching. The index is much smaller than a trigram index on this many rows.
11. An 8 digit code can be UPC E or EAN 8. The scanner tells us which. When typed by hand, a valid UPC E wins since this is mostly for US food.
12. Total carbs use the US meaning (with fiber) when Open Food Facts lists it. If they only list the European value, that value is used.
13. A recipe shows "not listed" for a nutrient if any food in it is missing that nutrient. A partial sum would look right and be wrong. The day view shows the sum and says how many foods did not list it.
14. If Open Food Facts limits the server, the browser asks them directly. The server reads and checks that answer again, saves it as not checked, and replaces it with its own copy later.
15. A fix of an Open Food Facts product stores only the group that changed (name, brand, numbers, or ingredients), so their data is not copied into our table.

## Accounts and families

16. The secret in email links sits after a `#` so it never shows up in server logs.
17. An owner who leaves hands the family to the person who has been in it the longest. If nobody else has a login, the family is removed.
18. Profiles that a person looks after leave the family with them.
19. Removing someone turns off all open invite codes, so they cannot rejoin with an old one.
20. Family never sees birth date, height, sex, or pregnancy, even though goals are shared. If a person has weight goals off for age, family is not told why.
21. "Let my family log for me" also lets family fix or remove entries in that diary.
22. Without a Brevo key nobody can confirm an email by link. `npm run admin:verify` does it from your computer.

## Limits

23. A person can add or fix 30 shared products an hour. The admin has no limit.
24. Rate limits are kept in memory, since there is only one server.
25. Migrations run during the Render build, not at each start, so waking up stays fast.

## The app itself

26. Every new diary entry and water tap goes through a queue on the phone, even with a good connection. It shows right away, and the id made on the phone stops doubles when something is sent twice.
27. With no connection, a day the phone never loaded opens empty with a note that older food may be missing, so food can still be added.
28. The service worker is written by hand. It only keeps the app's own files. Diary and food data never go into it.
29. The opening screen is one drawing moved by CSS, so Chip waves before any code has loaded. The full eating scene takes over after that.
30. Chip sits in the corner on screens 1440 pixels and wider. Below that he would cover the page.
31. A saved meal is logged as separate foods, so each one can be changed or removed. A recipe is logged as one food.
32. "Check the label" opens an existing food as one serving, because that is what a package shows. Numbers nobody touched are saved exactly as they were.
33. Rate limits use the address that Cloudflare reports, since Render sits behind it. The usual forwarded header can be made up by the caller.

34. Plain USDA foods come before products in search, so "egg" finds an egg first. Their starting amount is the one people count with, like 1 medium banana.
35. The full USDA import of October 2026 came to 256 MB with ingredients, far under the 700 MB stop.
36. Chip is a turquoise bag, and the buttons use a darker turquoise so white text stays easy to read. He has chips sticking out of his top. Each of his colors can be changed with a CSS variable, so another color is a small change.
37. His animations are whole poses with smooth curves between them, and his hands swing around the shoulder like an arm does. A script steps through every scene and fails on any jump.
38. Product photos from Open Food Facts are never copied. We keep only the link, in its own table, and the phone loads the picture from their site.
39. Photos from people are shrunk on the phone to about 480 pixels and 60 KB, then kept in Postgres. That needs no new service. They stop at 80 MB in total.
40. A photo works like a shared product. Anyone signed in can add, change, or remove one, and a private food's photo is only for its owner.
41. Search asks Open Food Facts for the photos of a whole result list in one request, at most 4 times a minute. A failed request is not saved, so it is asked again later.
42. Water takes any amount. The last size someone typed stays as a button.
43. The look is lighter: thin edges, flat buttons, and the round display font is only used for the app name.
44. The opening screen is always dark purple, the same as the home screen icon, so launching looks like one thing in light and dark mode. The page draws it with CSS before any script loads, then the app takes it over with the live Chip and it lifts away when the server answers.
45. The logo in the app is built into the app's files (`web/src/chip/logo.svg`), so a phone can never show an old saved copy. The service worker also fetches the icons again with each new version.
46. Diary entries show the food's photo. The day lookup finds them by ref, and a private food's photo is only given to its owner.
47. Only the arrows (and the arrow keys) change the day. Swiping the page did it too easily while scrolling. The first tab is called Home.
48. A lose or gain goal saved with empty daily boxes takes the suggested calories and points, shown in gray in the boxes first. Without a daily number the home page had nothing to show. The suggestion button saves right away, and phones get a second save button right under the goal.
49. The goals, recipe, and food forms wait for the newest data from the server. They used to open from the copy on the phone, and saving that could wipe newer changes.
50. Planned food lives in its own table and never counts toward a goal until it is added to the diary. The diary entry remembers its plan, so removing it brings the plan back, with no second copy of what is done.
51. A planned recipe follows the recipe. If the recipe changes, the plan and grocery list change too. A saved meal is planned food by food, so each one can be changed.
52. The grocery list buys whole recipes unless that is turned off. Two planned servings of a recipe that makes 4 still means cooking it once. Ticks remember which planned foods they were for, so planning more brings the line back.
53. Popup windows cannot be scrolled out of place anymore (`overflow: clip`), and each new step in one starts at the top.
54. Profile pictures are cropped to a small square on the phone and kept in their own table. Only the person and their family can load one, and only someone who manages the profile can change it.
55. Meal photos are read by Gemma on Cloudflare Workers AI. Their free plan needs no card, stops with an error at the daily limit instead of charging, and Cloudflare says it does not keep or train on what is sent. The AI only names foods and guesses weights. All nutrition comes from USDA foods, and the person checks the list before anything is added. Only plain USDA foods are used, so the ODbL data stays apart.
56. Each login can have 30 meal photos read in a day, so one person cannot use up the free amount for everyone. The count is in memory, so a restart clears it. Cloudflare's own limit still holds.
57. "Calories at most" under daily nutrient goals is the same number as "Daily calories". There is only one, so the two can never disagree, and the age rules cover both.
58. iPhones ask for the camera every time it is opened, and a home screen app has no setting to remember the answer. So on iPhones the camera is paused between scans, for up to 5 minutes, and used again. Other phones remember, so there the camera is turned off right after a scan.
59. The diabetic friendly diet starts with the US label daily values for fiber, added sugar, saturated fat, and sodium. It sets no carb limit, because that is personal and a wrong one could hurt someone who takes insulin. Meals show their carbs, and foods with 10 g or more of added sugar in a serving are pointed out, which is what US labels call high.
60. Pregnant or breastfeeding adults can set calories, points, and weight goals, because the owner asked for it. The suggestion adds 0, 340, or 450 calories by trimester, and 330 or 400 while breastfeeding. It never cuts while pregnant, stays at 1800 or more, and allows at most 1 pound a week while breastfeeding. A lower typed number is saved, with a note to ask a doctor.
61. Something typed under "Add a goal" is saved even if Add was not tapped. Calories there are always the daily calories.
62. A nutrient goal can be a target, a range, at least, or at most. The home page always shows the real amount, how much it is over, and a line on the bar where the goal is. The low end of a calorie range is kept as "calories at least" next to the daily calories, so older copies of the app still work.
63. The page has a maximum scale of 1, because the owner does not want phones to zoom in when someone types. On Android this also turns off pinch to zoom.
64. The home page shows every goal as a ring, up to 8, and as a tile with a bar. The 8 colors were checked for colorblind people in light and dark. A color is saved by itself, so picking one never saves half finished goals.
65. The middle tab is Add. It picks the meal first and then how to add. Scan is one tap further, and still on the home page.
66. Google Health is read only when someone opens the app, and kept in the server's memory for 5 minutes. The numbers never go in the database, on the phone's storage, or to family. The old Fitbit API is gone, and Fitbit data comes through Google Health now. The app stays unverified at Google, which is free and allows up to 100 people. From what other developers report, the paid review is only needed above that.
67. Calories burned past the active calories goal can be added to that day's food, because the owner asked for it. It is off until the person turns it on, and they pick all or half. Only the part past the goal counts, up to 1000 calories, and points get the matching share. It never carries to the next day.
68. The extra is worked out on the phone from Google Health, and is not saved. So a day older than 2 weeks shows the plain goal again. Family sees the plain goal unless the person shares Moving, because the extra would give away health data.
69. The calorie suggestion uses what the watch says a person burns, once there are 5 full days. A number under what the body needs at rest, or over 2.5 times that, is not used. The lowest amounts and the pregnancy extras still apply.
70. People under 18 can have goals for steps, active minutes, and sleep, but not for burning calories.
71. Each person picks what family can see with a switch for each thing: foods, points, calories, other nutrition, water, meal plan, past days, goals, weight, notes, diet and allergies, profile picture, moving, sleep, and heart rate. The server takes hidden things out, so they never reach another phone. Only the name and its color always show, because a family list needs them.
72. A goal only shows when both Goals and its own number are on. If foods are hidden but points or calories are on, family gets the total for the day and nothing about the foods.
73. Health numbers start hidden and only show if the person turns them on. Everything else keeps what each person had before. Weight from Google is never sent to family.
74. Family who can log but cannot see every number can still add food, move it, or change the amount. They cannot change the numbers, so a hidden number is never wiped by mistake.
75. The three old sharing columns stay in the database unused, so the old copy of the app keeps working while a new one goes live.
