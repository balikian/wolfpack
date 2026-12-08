# Wolfpack

A private, invite-only website for one group of friends (up to about 30 people) to plan hikes, parties and get-togethers, chat, and share photos and video. Secret spots such as fishing holes and mushroom patches stay visible only to the circles allowed to see them.

Built with Next.js 16 on Vercel, Supabase, Resend and Leaflet with OpenStreetMap tiles. Place search uses Photon (photon.komoot.io), a free OpenStreetMap search service; please keep its use light.

## Status

Step 3 has started: sign-in with an emailed magic link works, and every page except `/login` requires a signed-in member. See [ROADMAP.md](ROADMAP.md) for what's next.

## Run it locally

Needs Node 22 or newer.

```sh
git clone https://github.com/balikian/wolfpack.git
cd wolfpack
npm install
cp .env.example .env.local   # then fill in the Supabase URL and publishable key
npm run dev
```

Open http://localhost:3000.

To test as different people without waiting for emails, set `DEV_ACCOUNT_SWITCHER=on` in `.env.local` (it also needs `SUPABASE_SECRET_KEY`). Then More and the sign-in page link to `/dev/switch`, which signs you in as any member with one click. It works only under `npm run dev`; production builds, including Vercel's, turn it off.

## Supabase settings

Set these in the Supabase dashboard:

- **Authentication → Sign In / Providers:** turn off "Allow new users to sign up". People join only through invites.
- **Authentication → URL Configuration:** set Site URL to `https://www.wolfpackindustries.club`, and add `http://localhost:3000/**`, `https://wolfpackindustries.club/**` and `https://www.wolfpackindustries.club/**` to the redirect URLs.
- **Authentication → Emails → Templates → Magic Link:** use the subject and body in `supabase/email-templates/magic-link.html`. The link opens on whichever site it was requested from, so sign-in works on localhost too. The link goes to `/auth/confirm`, whose page signs in with a script once it opens in a browser, so scanners that only fetch the link can't use it up, and it works in any browser.
- **Authentication → Emails → SMTP Settings:** custom SMTP through Resend (`smtp.resend.com`, port 465, username `resend`, password = a Resend API key with sending access to `mail.wolfpackindustries.club` only), sender `no-reply@mail.wolfpackindustries.club`.
- **Authentication → Users:** add yourself with "Add user" so you can sign in before the invite flow exists.

## Database

SQL lives in `supabase/`:

- `migrations/`: schema changes, applied in filename order. Paste each new one into the Supabase SQL editor and run it once.
- `tests/`: checks the access rules (who can see and change what), one file per migration: `access_core_test.sql`, `events_test.sql`, `circle_managers_test.sql`, `event_trail_links_test.sql`, `chat_test.sql`, `profile_test.sql`, `circle_join_requests_test.sql`, `spots_test.sql`, `notifications_test.sql`, `push_test.sql`, `unread_test.sql`, `photos_test.sql`, `event_posters_test.sql`, `profile_photos_test.sql`, `carpools_test.sql`, `check_ins_and_points_test.sql`, `rsvp_pushes_and_viewers_test.sql`, `event_sharing_test.sql`, `event_invites_test.sql` and `chat_readers_test.sql`. They check the rules as of the latest migration, so run them after all migrations. Safe to run on the live project at any time: each works inside one transaction and rolls everything back. A single row saying "All … tests passed" means every check passed; a failure stops with a message starting `FAIL:`.
- `npm run test:db` runs every test file locally first, without touching the real database: in PGlite (Postgres in WebAssembly), with a stand-in for Supabase's auth schema and roles, all migrations applied and the real-looking rows in `tests/seed.sql` loaded. `npm run test:db -- unread` runs only matching files. It also fails a test that leaves rows behind. The Supabase SQL editor is still the real check before a release.
- `bootstrap_admin.sql`: run once to make yourself the first admin. Fill in your name and email in the editor; don't commit them.

How access works: a sign-in account alone grants nothing. A person needs an active row in `members`. Shared content is visible to Everyone (`circle_id` is null) or to one circle, checked by `public.can_see(circle_id)`. Secret circles are invisible to non-members, and admins can manage a secret circle's membership without seeing its content.

## Environment variables

| Name | Where it's used |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (safe in the browser; data is protected by row-level security) |
| `NEXT_PUBLIC_SITE_URL` | Fallback base URL for sign-in and invite links |
| `SUPABASE_SECRET_KEY` | Supabase secret key, server only. In Vercel set it as type Secret; never prefix it with `NEXT_PUBLIC_` |
| `DEV_ACCOUNT_SWITCHER` | Local only. `on` enables the account switcher at `/dev/switch` under `npm run dev`. Never set it in Vercel |
| `RESEND_API_KEY` | Resend key for invite emails, server only, sending access to `mail.wolfpackindustries.club`. In Vercel set it as type Secret |
| `CRON_SECRET` | A long random string, server only. Vercel sends it when it calls the daily email job (`/api/cron/daily`, scheduled in `vercel.json` for 16:00 UTC: 8 AM Pacific in winter, 9 AM in summer); the job refuses calls without it. In Vercel set it as type Secret |
| `SEND_NOTIFICATIONS` | Leave empty. Event emails and pushes only go out from the live site (`VERCEL_ENV=production`); elsewhere they are printed to the server log, because localhost uses the real database and real addresses. `on` sends them anyway |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public half of the push notification key pair (`npx web-push generate-vapid-keys`). Built into the pages, so redeploy after setting or changing it |
| `VAPID_PRIVATE_KEY` | Private half, server only. In Vercel set it as type Secret. Changing the pair means everyone turns notifications on again |
| `ANTHROPIC_API_KEY` | Anthropic API key for the pack name generator, server only. Use a key just for this site (so its usage and spending limit are separate). In Vercel set it as type Secret. Without it the generator says it isn't set up |

Keep `.env.local` out of git. The Supabase secret (service-role) key never goes in this repo; set it only in Vercel's environment variables when a feature needs it.

## Layout

- `src/proxy.ts`: refreshes the session on every request and sends signed-out visitors to `/login`
- `src/lib/supabase/server.ts`: Supabase client for server code, acting as the signed-in person
- `src/lib/supabase/admin.ts`: Supabase client with the secret key; skips row-level security, so it's used only for accepting invites and blocking sign-in
- `src/lib/members.ts`: `requireMember()` and `requireAdmin()` for pages and actions
- `src/lib/accounts.ts`: looks up an account and its membership by email (server only)
- `src/lib/email.ts`: sends email through Resend
- `src/lib/notify.ts`, `src/app/api/cron/daily/`: event emails. New events, changes and cancellations are sent right after the change (Next `after()`); the daily job sends day-before reminders and the Monday roundup, recording each in `notifications_sent` so a retried run never sends twice. Recipients follow the event's audience, then each person's choices on their Profile (`notification_settings`)
- `src/lib/push.ts`, `src/app/(app)/profile/push-settings.tsx`, the end of `public/sw.js`: push notifications (web push, `web-push` library). Each device that turns them on is saved in `push_subscriptions` (server only; addresses must be a known push service). Pushes go out with the emails, plus chat messages, and answers on events you made (`notifyRsvp`, to the event's maker); signing out unsubscribes the device. iPhones only allow push in the home screen app
- `src/lib/circles.ts`: circle types and form checks
- `src/app/(app)/`: every signed-in page. Its `layout.tsx` is the frame: the green top bar with the logo, links along the top on desktop (`src/components/app-nav.tsx`) and a tab bar along the bottom on phones (Basecamp, Events, Circles, Spots, Chat, More). `more/` lists what doesn't get a tab
- `src/app/globals.css`, `src/lib/look.ts`, `src/components/theme.tsx`: the look from the phone mockup (fonts, colors, topo background, trail blazes, trail signs, stamps, notebook paper) and the three looks: Trailhead, Campfire and Alpine. The page follows the phone (Trailhead when light, Campfire when dark) unless someone picks one on their profile page; the choice is saved in that browser
- `src/components/badge-screen.tsx`: the full logo badge on the sign-in, invite and no-access pages
- `src/app/(app)/members/`: member directory (with call and text links), invites and admin tools
- `src/app/(app)/profile/`, `src/lib/profile.ts`: your profile: edit your real name, pack name and phone, see your account, circles and RSVPs
- `src/lib/names.ts`: names show as "Real Name (Pack Name)"; the home greeting uses the pack name
- `src/app/(app)/profile/pack-name/`, `src/lib/pack-name-generator.ts`: the pack name generator. A few questions about you outdoors go to Claude (Opus 5.5, through the Anthropic API) for five name ideas; the answers aren't saved. If the model declines, the API retries on a fallback model
- `src/app/(app)/circles/`: circles list, circle pages, adding, removing and managing people, and asking to join open circles (managers and admins approve)
- `src/app/(app)/events/`: events and hikes: list, new, edit, event page with RSVPs and map
- `src/app/(app)/spots/`, `src/lib/spots.ts`: spots (fishing holes, mushroom patches and the like): map and list, new, edit, spot page with directions, notes and the months it's good. Shared with a circle by default; row-level security keeps a spot, coordinates included, from anyone outside its audience
- `src/components/map-picker.tsx`, `map-view.tsx`, `map-common.ts`: Leaflet maps (tap to drop a pin; read-only view) with a switcher for OpenStreetMap, USGS topo and USGS satellite tiles
- `public/sw.js`, `src/components/offline-sync.tsx`, `src/lib/offline-spots.ts`: offline spots. The service worker keeps the new-spot page, the site's code and map tiles you've viewed, so the page opens with no signal; spots saved then wait on the phone (IndexedDB) and upload when there's signal. Production builds only: test with `npm run build` and `npx next start`
- `src/app/manifest.ts`, `public/icons/`, `src/app/favicon.ico`, `icon.png`, `apple-icon.png`: add to home screen and the browser-tab icon, made from the head close-up of the final logo
- `public/brand/`: the final Wolfpack logo for the site: `wolfpack-logo-full.png` (full badge, for the sign-in screen) and `wolfpack-mark-128.png` (head close-up, for the round mark in the top bar). The full-size originals and the print file live outside the repo
- `src/components/place-field.tsx`, `place-search.ts`: place name with search-as-you-type (places used before, then Photon results) that drops the map pin
- `src/app/(app)/chat/`, `src/components/chat/chat-room.tsx`, `src/lib/chat.ts`: chat rooms (Everyone at /chat, plus one on each event and circle page), live through Supabase Realtime
- `src/app/(app)/photos/`, `src/components/photos/`, `src/lib/photos.ts`, `src/lib/photo-prep.ts`: photos. Standalone albums (Everyone or a circle) plus an album on every event page; an event’s maker or an admin can make one of its photos the poster, shown large under its name (`src/components/photos/event-poster.tsx`). The browser resizes each photo (2048 px, plus a thumbnail) and re-encodes it, which drops GPS and other metadata, then uploads straight to the private `photos` bucket; pages show them through signed links. The bucket stops taking uploads at 900 MB (the free plan has 1 GB). Deleted photos’ files are removed right after, and by the daily job
- `src/lib/avatars.ts`, `src/components/avatar.tsx`, `src/components/avatar-editor.tsx`, `src/app/avatars/`, `src/app/welcome/`: profile photos. You pick a photo, drag and zoom it into a circle, and only that 512 px square is uploaded (re-encoded, so no metadata) to the `photos` bucket as `<member id>/<uuid>-avatar.jpg`. Pages show it through `/avatars/<member id>/<uuid>`, which only people in the pack can load and which browsers keep for good (a new photo gets a new link). People without one show their initials. New members get the chance to add one right after joining (`/welcome`), and admins can take one down from Members.
- `src/app/(app)/events/[id]/rides.tsx`, `bring-list.tsx`, `src/app/(app)/events/extras-actions.ts`, `src/lib/event-extras*.ts`: carpools on hikes, fishing trips, mushroom hunts, camping trips and "other" events, and bring lists on every kind (`carpools` and `bringList` in `EVENT_KINDS`). Drivers offer seats (and where and when they leave); others take a seat until the car is full, one per event; a need-a-ride list shows who is still looking. The driver or an admin can take someone out or call the car off, which puts its riders back on the need-a-ride list. Anyone adds to the bring list and claims what they will bring. Drivers and riders get phone notifications about their car (`notifyCarpool` in `src/lib/notify.ts`; "Carpools" on Profile).
- `src/app/(app)/events/[id]/check-in-buttons.tsx`, `crew.tsx`, `src/app/(app)/events/attendance-actions.ts`, `src/lib/points*.ts`, `src/app/(app)/leaderboard/`: check-in and points. RSVPs settle when an event starts; from then until 48 hours after it ends (`eventPhase` in `src/lib/events.ts`) the page asks "Were you there?" instead, and Basecamp asks about anything you said you'd go to. The morning after an event ends, people who haven't checked in get a push (`sendCheckInNudges`, from the daily cron). Anyone can name a campout's chef and sous chefs for each night, or a party's hosts (`crew` in `EVENT_KINDS`). Points are worked out in the database by the `points_ledger` view, from check-ins, chefs and hosts, events made, cars driven, bring-list items and no-shows; the values are in the `point_values` table, which admins edit on the leaderboard page. The leaderboard is per year (a tab for each year), with each person's breakdown, and shows only what the viewer can see.
- `src/app/e/`, `src/app/g/`, `src/components/guest/`, `src/lib/guests*.ts`, `src/app/(app)/events/share-actions.ts`, `[id]/share-link.tsx`: sharing events with people outside the pack. Any member who can see an event makes its share link (`/e/<token>`, one per event; the maker or an admin can turn it off or swap it). Anyone with it sees the event (no circle name, chat, photos, rides or points; first names only) and answers with a name and email, without signing in; they're sent to their own page (`/g/<token>`, also emailed by `sendGuestLink`) to change their answer and use the bring list. Guests never sign in: the server does it all with the secret key through the `guest_*` database functions, which only it can call. Members see guests in who's coming and on the bring list; the maker or an admin can remove one. `/e` and `/g` are public paths in `src/proxy.ts`. Members can also invite people by email (`[id]/invite-form.tsx`, `inviteGuests`, `public.invite_guest()`): each is added to the guest list with no answer yet and emailed their own link by `sendInvites`, from "<member> via Wolfpack" <invites@mail.wolfpackindustries.club> with replies to the member; the names and emails go into that member's own `member_contacts`. Guests who said I'm in or Maybe get changes, cancellations and a reminder the day before (I'm in only). Every guest email has a stop link (`/g/<token>/stop`: this event, or all Wolfpack emails via `email_opt_outs`, which also blocks future invites) and a one-click List-Unsubscribe header (`/g/<token>/unsubscribe`)
- `src/components/unread.tsx`: unread dots. `public.my_unread()` works out what's new for the person (in places they can see), the browser asks on each page change, on coming back on screen and once a minute, and event, circle and chat pages mark themselves seen with `public.mark_seen()`. The same rows give an event's maker "Seen it, no answer yet" and "Who's seen it" on their event page (`public.event_viewers()`, which only answers the maker), and chat rooms "Seen by" under the newest message (`public.chat_readers()`, for anyone in the room). Basecamp lists Pack chat and circles with new messages
- `src/lib/trails.ts`: WTA search links and trail link checks (WTA has no public API)
- `src/lib/time.ts`: event times are entered and shown in Pacific time, whatever the server's clock
- `src/app/invite/[token]/`: where an invite link lands; creates the account and signs the person in
- `src/app/no-access/`: shown to someone signed in without an active membership
- `src/app/dev/switch/`: local-only account switcher (see "Run it locally")
- `src/app/login/`: sign-in page and the server action that emails the link
- `src/app/auth/confirm/`: where the emailed sign-in link lands; signs in once the page opens, with a button as fallback
- `src/app/auth/callback/`: older code-exchange landing route, kept as a fallback
- `src/app/auth/signout/`: sign-out endpoint
