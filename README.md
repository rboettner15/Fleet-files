# Fleet Files (v1)

Phone app (PWA) for the company's shop equipment and vehicles: equipment list, notes, service records. Parts per equipment (with low-stock highlight).

## Run it
```
npm install
PORT=8080 node server.js
# or: ./start.sh   (runs in background, log in server.log)
```
Open http://localhost:8080. Data lives in `data/fleet.db` (SQLite via sql.js). Back that file up.

| Setting | Env var | Default |
|---|---|---|
| Owner sign-in for the original shop | `FLEET_OWNER_PIN` | off unless this is set. If it is unset, `FLEET_ACCESS_CODE` is used when that is set. If neither is set, owner sign-in does not start. |
| Older env name, only if `FLEET_OWNER_PIN` is unset | `FLEET_ACCESS_CODE` | unset |
| ~~Admin code~~ – **no longer used (v11)**, safe to delete | `FLEET_ADMIN_CODE` | – |
| Port | `PORT` | `8080` |
| Support email shown in the app and on `/support` | `FLEET_SUPPORT_EMAIL` | `rboettner15@gmail.com` |
| Privacy policy contact | `PRIVACY_CONTACT_EMAIL` | `rboettner15@gmail.com` |
| Database file | `DB_FILE` | `data/fleet.db` |

**Set `FLEET_OWNER_PIN` before real use.**

### Render env vars (v11)
- `DATA_DIR=/var/data` (keep as is)
- `FLEET_OWNER_PIN` – set this for the original shop’s owner sign-in. If it is missing and `FLEET_ACCESS_CODE` is also missing, that sign-in does not start.
- `FLEET_ACCESS_CODE` – used only when `FLEET_OWNER_PIN` is unset. Coworkers do not sign in with it.
- `FLEET_ADMIN_CODE` – no longer used; you can remove it.

## People & Permissions (v11)
- **Sign in = your name + your PIN.** The phone remembers you (a random session token, stored hashed on the server) until you tap Sign Out.
- **Owner (Robert):** type any name + the owner PIN (`FLEET_OWNER_PIN`). That opens the owner account, which is always an Admin and can't be removed or demoted. The first name you type becomes the owner's name.
- **Coworkers:** an admin adds them in ⚙ Settings → **👥 People & Permissions** → ＋ Add Person (name + a 4–8 digit PIN, Member or Admin). Tell them the name and PIN. Names aren't case sensitive.
- In the same screen: change anyone's role (Member/Admin), 🔑 Reset PIN (signs them out everywhere), Remove (their notes/records stay). The owner/last admin can't be removed or demoted.
- **Admins** can do everything. **Members** can always view and edit everything; the switches control adding/deleting. Defaults: parts add ✅ / delete ✅ (Parts page + machine parts), priority items add/delete ❌, notes/service/checklists/inspections/manuals add ✅ delete ❌, equipment add/delete ❌, to-dos add/delete ❌, edit chip lists ❌.
- Why records are add-yes/delete-no: mechanics need to log work as it happens, but the history is the shop's record, so only admins can erase it.
- Enforced on the server (403 "You don't have permission") and the buttons are hidden in the app. Notes/to-dos are stamped with the signed-in person's name; older notes keep their typed-in author.
- PINs are stored scrypt-hashed. 8 wrong tries for one name from one phone → 15-minute wait. Deletes no longer ask for the admin code.
- Additive migration: new tables `users`, `sessions`, `settings`; nothing existing is changed.

Five sample machines (Service Truck, Wheel Loader, Excavator, Diesel Generator, Dump Truck) are seeded once on first start. A database that already started keeps its existing rows. Delete samples: open the item → Edit Details → Delete Equipment (admins).

## iOS app (Capacitor)
The website at `/` is unchanged. The iOS project in `ios/` bundles `public/` inside the app and talks to the server for data. It does not load the live site in a WebView (`server.url` is not set). On a Mac, after `npm install`:

```
npx cap sync ios
```

Open `ios/App/App.xcworkspace` (or `App.xcodeproj` if CocoaPods has not been installed yet) in Xcode. Signing, a paid Apple Developer account, and App Store Connect submission are done there. The app id in `capacitor.config.json` is `com.fleetfiles.shop`.

Native behavior that the website does not need: camera or photo library for machine and part photos, the share sheet, Safari view for manuals and supplier links, a 7:00 local reminder for open priority items, and last-fetched lists when the phone is offline.

## Privacy (App Store)
- Public privacy policy: `/privacy` (also `/privacy.html`, `/privacy-policy`). It is served from `legal/privacy.html` with no sign-in. Set `PRIVACY_CONTACT_EMAIL` to change the contact address (default rboettner15@gmail.com).
- In the app: a privacy notice and link on the login screen, a Settings → 🔒 Privacy & Data sheet, Delete My Account (`POST /api/me/delete` with `{pin}`; the name is removed from records they wrote and shop equipment stays), and a notice under photo/file pickers.
- App Store Connect answers, the iOS wrapper keys, and the privacy manifest are in `docs/app-store-privacy.md` and `ios-privacy/PrivacyInfo.xcprivacy`.

## Install on a phone (needs an HTTPS URL)
- iPhone: open the URL in **Safari** → Share button → **Add to Home Screen** → Add.
- Android: open in **Chrome** → ⋮ menu → **Install app** (or "Add to Home screen").

## API (all need header `x-session` or the session cookie from `POST /api/login`; photo and file links do not put the session token in the URL)
`GET /api/me`, `POST /api/logout`, admin only: `GET/POST /api/people`, `PUT/DELETE /api/people/:id` (`{role}`, `{pin}`, `{name}`), `PUT /api/permissions` (`{eq_add:true,…}`).
`GET/POST /api/equipment`, `GET/PUT /api/equipment/:id`, `DELETE /api/equipment/:id` (admin or member with permission),
`GET/POST /api/equipment/:id/notes`, `GET/POST /api/equipment/:id/service`, `GET /api/equipment/:id/photo`.
`PUT /api/equipment/:id/photo` (`{photo: dataURL|null}`), `GET /api/parts` (all machine parts with their machine name/unit, used by the Parts page search), `GET/POST /api/equipment/:id/parts`, `GET/PUT/DELETE /api/parts/:id`, `GET /api/parts/:id/photo`.
Parts fields: name, part_number, manufacturer, qty, reorder_level (LOW when qty ≤ reorder_level), bin, supplier, price, url, notes, photo. Sample parts are seeded once on a new database.

## Parts page (shop parts, v7)
The main screen has an **Equipment | Parts** switch under the header. The **Parts** page holds loose spare parts lying around the shop that aren't tied to a machine: name, part #, brand, category, qty on hand, low-stock level, location/bin, which machines it fits, supplier, notes, and a photo (resized on the phone and stored in the DB like equipment photos).
- Filter chips by category and All / In stock / Low stock. Tap a part for big **− / +** quantity buttons; Edit to change details; Delete needs permission (admins by default).
- The search bar on this page searches **any** part: shop parts plus every machine's parts (shown under "On Equipment" with the machine name and unit #). Tapping a machine part opens that machine's Parts tab with the part highlighted. The Equipment page search is equipment-only.
- Stored in the new table `loose_parts` (`CREATE TABLE IF NOT EXISTS`). Four sample shop parts are seeded once (flag file `fleet.db.loose-seeded`), so they don't come back after you delete them.
- API: `GET/POST /api/loose`, `GET/PUT/DELETE /api/loose/:id` (DELETE needs `x-admin-code`), `POST /api/loose/:id/qty` (`{delta:+1|-1}`), `GET /api/loose/:id/photo`.

## Priority page (v12)
- 4th main tab **Priority** (always red, with a red ❗ icon and a yellow count of open items, shown on every main page). A separate list for urgent things (safety, breakdowns, parts needed) – its own table `priority_items`, not a filter of the To Do List.
- Same layout as the other pages: search bar, editable chip rows **Status** (Open / In progress / Done) and **Category** (Safety / Breakdown / Parts needed / Other), cards with tap-to-mark-done, ＋ Add Priority Item, detail view, optional machine (tap to open it), optional due date (red when overdue), who added it and when.
- Deleting a status moves items to Open; deleting a category leaves items with no category. Deleting a machine keeps its priority items, just unlinked.
- Permissions: new switches **Add priority items** / **Delete priority items** (Members off by default, like to-dos). Members can still view, edit and mark done.
- Additive migration: new table `priority_items`, lists seeded once (flag `fleet.db.lists4-seeded`). API: `GET/POST /api/priority`, `GET/PUT/DELETE /api/priority/:id`, `PUT /api/priority/:id/done {done}`; list kinds `pri_status`, `pri_category`.

## To Do List (v10)
- Third main tab next to Equipment and Parts (`#/todo`). Own search (to-dos only: title, details, machine, who added), two editable chip rows: **Status** (Open / In progress / Done) and **Priority** (High / Normal / Low), each with ✎ Edit; “All” is fixed.
- A to-do has title, details, status, priority, optional machine (tap it on the card to open that machine), optional due date (overdue shows red), who added it (your name from sign-in), created/updated/done times.
- Tap the round check on a card (or ✓ Mark Done in the detail) to mark done / reopen. “Done” and “Open” keep working if renamed (roles).
- Deleting a to-do Delete needs permission (admins by default). Deleting a status/priority in use moves those to-dos to Open / Normal (or the first left). Deleting a machine keeps its to-dos, just unlinked.
- Additive: new `todos` table (`CREATE TABLE IF NOT EXISTS`), lists seeded once via `fleet.db.lists3-seeded`. API: `GET/POST /api/todos`, `GET/PUT /api/todos/:id`, `PUT /api/todos/:id/done {done}`, `DELETE /api/todos/:id` (admin). List kinds `todo_status`, `priority`.

## Editable types & categories (v8)
- The **Types** chips (Equipment page) and **Category** chips (Parts page) end in a dashed **✎ Edit** chip. It opens a sheet to add, rename (type in the box), move ↑/↓, or delete.
- Renaming updates every machine / shop part that uses the old name. Renaming onto an existing name merges them.
- Deleting Delete needs permission (admins by default). The sheet first says how many records use it; machines move to “other”, shop parts become blank (no category). Nothing else is deleted.
- Add/Edit forms pick from these lists; “＋ New type…/New category…” lets you type a new one, which is added to the list automatically.
- Stored in a new `lists` table (additive). Seeded once (`fleet.db.lists-seeded`) from the built-in defaults plus any types/categories already used.
- **Status & stock (v9)** are editable the same way (✎ Edit at the end of the Status row on the Equipment page and the Stock row on the Parts page; the “All” chip is fixed).
  - Status: the add/edit form and the status buttons on a machine use the list. Built-in statuses keep their colors when renamed (green / orange / red); new ones are blue. Deleting a status in use moves those machines to “in service” (or the first status left); at least one status must remain.
  - Stock: defaults In stock / Low stock / Out of stock are **automatic** from qty and “Low at” (renaming keeps them automatic). A part can also be set to a stock status by hand in its form (e.g. “On order”); “Automatic (from qty)” is the default. Deleting a stock status in use puts those parts back to Automatic. Note: qty 0 now shows under “Out of stock” (before v9 it was under “Low stock”); the orange LOW warning is unchanged.
  - Additive migration: `lists.role` and `loose_parts.stock` columns (ADD COLUMN only), seeded once via `fleet.db.lists2-seeded`. `kind` in the API can also be `status` or `stock`.
- API: `GET /api/lists`, `POST /api/lists/:kind {value}`, `PUT /api/lists/:kind {from,to}`, `PUT /api/lists/:kind/order {values}`, `GET /api/lists/:kind/usage?value=`, `DELETE /api/lists/:kind?value=&replace=` (admin). `kind` = `type` or `category`.
- Custom types use the generic “other” stock photo until a unit photo is added.

## Procedures tab (v4)
Each equipment piece has a **Procedures** tab next to Notes / Service / Parts:
- **Inspection checklists** – make a named list (one item per line), tap **Start Inspection**, mark each item Pass/Fail with an optional note, save. Past inspections (who, date, pass/fail) are listed under the checklist. Deleting a checklist or inspection Delete needs permission (admins by default).
- **Manuals & documents** – upload a PDF, photo, or Office file (max **25 MB**) with a title; tap to open (PDFs open in Safari's viewer), rename, or delete (admin code).
- Files are stored on disk in `DATA_DIR/docs/` (e.g. `/var/data/docs` on Render) with random names, **not** in the database. Back up that folder along with `fleet.db`.
- API: `GET/POST /api/equipment/:id/checklists`, `GET/PUT/DELETE /api/checklists/:id`, `GET/POST /api/checklists/:id/inspections`, `DELETE /api/inspections/:id`,
  `GET /api/equipment/:id/docs`, `POST /api/equipment/:id/docs?title=&filename=&type=` (raw file body), `GET /api/docs/:id/file`, `PUT/DELETE /api/docs/:id`.
- New tables (`checklists`, `inspections`, `documents`) are created with `CREATE TABLE IF NOT EXISTS`; existing data is untouched. No new env vars or dependencies.

## Permanent hosting (recommended)
The app needs an always-on server with a persistent disk (for the SQLite file). A `Dockerfile` is included (stores DB at `/data/fleet.db`).
- **Fly.io (cheapest):** smallest always-on machine shared-cpu-1x/256MB ≈ **$2.19/mo** + 1 GB volume **$0.15/mo** + egress $0.02/GB (fly.io/pricing, checked Oct 2026). No free tier; credit card required after trial. `fly launch`, `fly volumes create data --size 1`, mount at `/data`, `fly secrets set FLEET_ACCESS_CODE=… FLEET_ADMIN_CODE=…`.
- **Render (simplest dashboard):** Starter web service **$7/mo** + persistent disk **$0.25/GB/mo** (render.com/pricing, checked Oct 2026). Free tier cannot attach a disk, so data would be lost on restart — don't use free.
Both give a permanent HTTPS URL, so the home-screen app keeps working.

## Priority count badge (v15)

When there are open priority items, the red Priority tab shows a yellow number in its top-right corner, inside the tab box (99+ for very large counts). It is hidden at 0 and updates right away when items are added, finished, or deleted (single ✕ or mass delete).

## Deleting things (v14)

- **✕ on every card.** Machines, shop parts, machine parts, to-dos, priority items, and inside a machine: notes, service records, checklists, inspections and manuals. Tapping ✕ never opens the card. It always asks first: “Delete <name>? This can’t be undone.” → **Cancel** or red **Delete**.
- **Deleting a machine** also deletes its notes, service records, parts, checklists, inspections and manual files. Linked to-dos and priority items are kept (just unlinked). The confirm box says so.
- **Mass delete.** On Equipment, Parts, To Do List and Priority, tap **☑ Select**. Tap cards to tick them, or **Select all** to tick everything currently shown (after your search/filters). Then tap red **Delete (N)** and confirm “Delete N items?”. **Done** leaves select mode.
- **Who can delete:** ✕ and Select only show for people allowed to delete that kind of item (admins always; members per Settings → People toggles, by default parts only). The server checks this too (`POST /api/bulk-delete {kind, ids}` returns 403 otherwise).

## CREDITS (photos)
All photos are from Wikimedia Commons, stored in `public/photos/`. They are resized or cropped, and manufacturer marks were removed where a photo still showed one. Also shown in the app under Settings → Photo Credits.

- **background (pit)**: U.S. Department of Agriculture, photo by Lance Cheung, Public domain (US federal government work). Electric shovel loading a haul truck in an open-pit coal mine near Wright, Wyoming — https://commons.wikimedia.org/wiki/File:20190802-OSEC-LSC-0598_(48443511726).jpg (cropped/resized to `public/photos/pit-mobile.webp` and `pit-desktop.webp`; the Caterpillar word on the canopy was removed; used as the fixed full-screen app background)
- **header photo** (`header-semis.webp`, top bar behind “Fleet Files” on every page): Greg Henshall / FEMA, Public domain (US federal government work) — “Debris trucks lined up for work in Iowa”. https://commons.wikimedia.org/wiki/File:FEMA_-_36569_-_Debris_trucks_lined_up_for_work_in_Iowa.jpg — cropped to the bed of one orange debris truck, 1290×322 WebP, with manufacturer names out of frame and a dark gradient for readability; cached offline by the service worker.
- **app icon** (`apple-touch-icon.png`, `icon-192/512.png`, `favicon.*`, and the iOS 1024 icon): U.S. Navy photo by Photographer’s Mate 3rd Class Ronald Gutridge, Public domain — square crop of a tractor-scraper at Naval Mobile Construction Battalion 4, Okinawa, 27 Dec 2005. https://commons.wikimedia.org/wiki/File:US_Navy_051227-N-3560G-001_Equipment_Operator_3rd_Class_Braden_Coffin_of_Naval_Mobile_Construction_Battalion_Four_(NMCB-4)_prepares_to_finish_his_operator%27s_qualification.jpg — the 1024 icon is opaque RGB (no alpha).
- **hero**: U.S. Navy, Public domain — the same Robertson Barracks excavator as the excavator photo, in a taller crop. https://commons.wikimedia.org/wiki/File:US_Navy_070521-F-8678B-073_Equipment_Operator_2nd_Class_Francis_J._Villareal_trains_on_the_excavator_at_Robertson_Barracks_Driver_Training_Area,_Australia.jpg
- **excavator**: U.S. Navy, Public domain — excavator training at Robertson Barracks, Darwin, Australia, 21 May 2007. Same file as hero.
- **loader**: U.S. Navy photo by Mass Communication Specialist 2nd Class Patrick W. Mullen III, Public domain — up-armored front-end loader, Helmand Province, 31 March 2009. https://commons.wikimedia.org/wiki/File:US_Navy_090330-N-8547M-020_A_Seabee_assigned_to_Naval_Mobile_Construction_Battalion_(NMCB)_5_uses_an_up-armored_front-end_loader_to_fill_a_HESCO_barrier.jpg
- **dozer**: Timothy A. Gonsalves, CC BY-SA 4.0 — https://commons.wikimedia.org/wiki/File:Bulldozer_Snow_Clearance_Shinko_La_Lungnak_Jun24_A7CR_00326.jpg — the model marking on the hood was removed.
- **dump-truck**: Wikideas1, CC0 — https://commons.wikimedia.org/wiki/File:Articulated_hauler.jpg — unchanged; no manufacturer name in the frame.
- **truck**: Tony Webster, CC BY 2.0 — https://commons.wikimedia.org/wiki/File:Ford_F-150_Pickup_Truck_in_the_Wyoming_Mountains.jpg — the grille badge was removed. The Commons title is kept for attribution.
- **trailer**: Georg Pik, CC0 — lowboy trailer in the snow, cropped to the deck and wheels. https://commons.wikimedia.org/wiki/File:Flatbed_semi-trailer_truck,_Russia.jpg
- **generator**: LukaszKatlewa, CC BY-SA 3.0 — trailer-mounted generator with the engine bay open. https://commons.wikimedia.org/wiki/File:Mobile_electric_generator.jpg
- **other**: Petty Officer 2nd Class Jordan Miller, Public domain — wheeled excavator at Camp America, Guantanamo. https://commons.wikimedia.org/wiki/File:Seabees_working_Guantanamo_DVIDS368282.jpg

CC BY-SA / CC BY photos require attribution (given above and in the app).

## Fonts
Title/wordmark font: **Oxanium** (600/700), self-hosted in `public/fonts/` from the @fontsource/oxanium package, SIL Open Font License 1.1 (`public/fonts/OFL-oxanium.txt`).

Test images in `test/` were drawn with Python/Pillow for testing (not real photos).

## Known limitations (v1)
- Logins are name + PIN (no email/password reset); a forgotten PIN is reset by an admin, the owner PIN by changing `FLEET_OWNER_PIN`.
- Offline mode is view-only (data cached from last online visit); adding/editing needs a connection.
- Photos (equipment and parts) are resized to max 1280px JPEG (~50 KB) on the phone and and stored in the database (fine for a small fleet).
- No automated backups — copy `data/fleet.db`.

## Demo mode
- **In-app:** tap **Try the demo** on the login screen. It loads the sample shop records, and all changes stay in this browser's localStorage, so the server DB is never touched. Use **Reset demo** or **Exit** in the yellow banner. App Review can use Try Demo with no account. Support is on the login screen and in Account.
- **Standalone file:** `demo/FleetFiles-Demo.html` is a single offline file of about 2.9 MB that needs no server. Open it from Files, a chat attachment, or any computer. Rebuild it with `python3 build-demo.py`.

## Design system v1 (Nov 2026)
One look across every screen. Tokens live in `public/ds.css` (loaded after `style.css`, which it overrides); icons in `public/icons.js`.
- **Color:** graphite surfaces + one accent, Signal Amber `#F2A900`. Dark: bg `#0E1013`, surface `#16191E` / `#1E2228` / `#272C33`, borders `#262B32` / `#353C45`, text `#F2F4F6` / `#A9B1BB` / `#7C8590`. Light: bg `#F4F3EF`, surface `#FFFFFF` / `#F0EEE9` / `#E6E3DC`, borders `#E3E0D9` / `#CFCBC2`, text `#15171A` / `#4F5660` / `#6B727C`, amber text `#8A5D00`. Status: ok `#3DBE7A` (light `#17804A`), warn `#F59E3B` (`#B45309`), danger `#F0524F` (`#C62828`, fill `#D92D2A`), info `#5B9BF0` (`#2563EB`). Status pills are a tinted background (14% dark / 8–10% light) with the status color as text.
- **Type:** Inter (400/500/600/700, self-hosted, SIL OFL `public/fonts/OFL-inter.txt`) for everything; Oxanium only for the wordmark and big quantity numbers. Sentence case everywhere; uppercase only for 12px field labels/overlines (+0.06em). Scale: 28/34 bold page title, 22/28 bold detail title, 18/24 semibold sheet title, 17/24 body, 15/20 secondary, 13/18 caption, 12/16 label, 11/14 tab label.
- **Icons:** Lucide line icons (ISC, `public/LICENSE-lucide.txt`), 2px stroke, round caps, `currentColor`, 20px inline / 24px nav. No emoji in UI chrome.
- **Spacing/shape:** 4pt scale (4, 8, 12, 16, 20, 24, 32, 40), 16px page gutter, 12px between cards. Radius 6 (tags) / 10 (inputs, buttons) / 14 (cards) / 20 (sheets) / pill (status, FAB). Dark mode separates with surface steps + 1px borders; light mode adds a soft card shadow.
- **Motion:** press 120ms scale .98, state changes 180ms, sheets 240ms slide-up, easing `cubic-bezier(.2,0,0,1)`; all reduced under `prefers-reduced-motion`.
- **Appearance:** Account → Appearance: Auto (follows the phone), Light, Dark. Stored per device (`localStorage.ff_theme`). Header keeps the real debris-truck photo in both modes; sign-in keeps the real pit photo.
- **Navigation:** bottom tab bar with four tabs: **Equipment · Parts · To Do · Priority**. Priority is its own red tab with a red exclamation mark. When the priority list is not empty, the open count sits in that tab’s corner, inside the same box. `#/todo`, `#/priority`, and `#/tasks` still open those lists. The account button is people, edit lists, appearance, photo credits, support, Privacy & Data, sign out, and delete account. The dashed “✎ Edit” chips moved to Account → Edit lists. List cards no longer carry ✕; delete from the item's Edit screen or with Select. The machine sub-tab stays **Procedures** (checklists and manuals). Offline shell cache is `fleet-files-v24`.
- **App icon:** the home-screen and iOS icon are a real photo of a tractor-scraper. The amber two-stripe mark is only in the FLEET FILES wordmark. The debris-truck header and the pit sign-in photo stay.
