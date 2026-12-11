# Roadmap

Plan for Wolfpack, taken from the requirements spec (v1 draft). Work happens in four steps; each step's list is what "done" means for it.

## Stack (agreed)

| Piece | Choice |
| --- | --- |
| App and hosting | Next.js on Vercel |
| Database, auth, file storage | Supabase (Postgres, row-level security, Realtime for chat) |
| Email | Resend (invites, magic-link sign-in, notifications) |
| Maps | Leaflet with free OpenStreetMap tiles |

## Step 1: Requirements and access model

- [x] Requirements spec (v1 draft)
- [x] Create the GitHub repo
- [x] Answer the open questions below (all answered Dec 5)

## Step 2: Confirm stack details

- [x] Map tiles: free OSM tiles are enough for now (Dec 5)
- [x] Storage limits: photos stay on the free plan, capped at 900 MB of its 1 GB; video is on hold (Dec 5)
- [x] Register a domain: wolfpackindustries.club
- [x] Verify wolfpackindustries.club in Resend for sending email
- [x] Point wolfpackindustries.club at Vercel

## Step 3: First working version

- [x] Invite flow: admin enters email, single-use link expires in 7 days (emailed through Resend; the admin can also copy the link)
- [x] Email invite links automatically through Resend
- [x] Profile photos: offered right after joining (skippable) and on Profile; drag and zoom to fit the circle; shown in the top bar, Members, circle member lists, event RSVPs and beside chat messages; initials until there is one; admins can take one down
- [x] App scaffold: Next.js 16, Supabase client, sign-in required on every page, noindex everywhere
- [x] Magic-link sign-in (one click in the email; the page signs in with a script so mail scanners can't use the link up)
- [x] Send sign-in email through Resend SMTP
- [x] Members directory and admin tools (new link, cancel invite, deactivate, reactivate, make or remove admin)
- [x] Circles: open and secret, circle managers, instant loss of access on removal
- [x] Circle managers choose other managers; a circle with managers always keeps at least one
- [x] Profile page: your name, role, the circles you're in and the ones you manage, and your RSVPs (editable name, phone and photo; the phone shows as call and text links in the members list)
- [x] Access-core database: members, invites, circles, circle membership, audit log, and row-level security on every table using one shared audience rule (Everyone or one circle), with tests
- [x] Open circles: "ask to join" requests that the circle's managers or an admin approve (shown on the circle page and as a notice on their home page)
- [x] Events and hikes with RSVPs, map pin and optional meetup spot and time (any member can create one, for Everyone or a circle they're in)
- [x] Place search on the map, trailheads and meetup spots used before as shortcuts, and a WTA link for hikes
- [x] Spots: shared with a circle by default, exact coordinates sent only to people who can see them (map of all your spots, directions, notes; the person who added a spot or an admin edits it)
- [x] Topo and satellite map layers (USGS, public domain, US only; sharp to zoom 16)
- [x] Pack names and real names ("Scott Balikian (Air Wolf)"), and an AI pack name generator from a few questions about you outdoors
- [x] The design from the phone mockup: final logo, fonts, topo background, ticket-stub events, trail-sign meetups, RSVP switch, field-notebook spots with "when it's good" months; tab bar on phones, top bar on desktop; Trailhead, Campfire and Alpine looks
- [x] Offline spots: the new-spot page opens with no signal, saves on the phone and uploads later (each spot has a key so it's never saved twice); map areas you've viewed show offline
- [x] Chat: Everyone room, one room per circle, one per event (Supabase Realtime); authors and admins can delete messages

## Step 4: Media and polish

- [x] Photos and albums: an album on every event plus standalone albums for Everyone or a circle; resized on the phone (GPS and other metadata dropped), private bucket, signed links; uploads stop at 900 MB on the free plan
- [x] Event posters: one of an event’s photos shown large under its name, picked by the event’s maker or an admin
- On hold: video uploads. Scott isn't sure the pack needs video (Dec 5); revisit if people ask for it.
- [x] Email notifications: new events (each, or a Monday roundup), changes and cancellations for people going, day-before reminders, and per-member choices on Profile
- [x] Push notifications on phones (iPhone home screen app, Android, desktop browsers): events like the emails, plus chat in your circles and events you're going to; Pack chat off by default; per-member choices and a test button on Profile
- [x] Unread dots: a marker on circles, events and chats with something new since you last looked (new or edited events, others' chat messages, and answers on events you made; on the Events, Chat and More/Circles links too)
- [x] Carpools and bring lists: carpools on hikes, fishing, mushroom hunts, camping and "other" events (not parties or get-togethers), bring lists on every event; drivers offer seats, others take them, a need-a-ride list, phone notifications for the people in a car; anyone adds to the bring list and claims items
- [x] Install to home screen: a banner on the home page for phones (Android's own Install button, iPhone steps), the steps kept on More, and sign-in by code inside the app
- [ ] Phone-friendly polish (planned for Dec 11, with loading older chat messages): a page-by-page pass at phone size. Check: a way back on deeper pages (the iPhone home-screen app has no Back button), the chat box with the keyboard up, small or crowded tap targets, things under the notch or home bar, anything wider than the screen. Anything Scott has noticed goes first
- [x] Attendance check-in (open from the start until 48 hours after an event ends; RSVPs settle at the start), with a Basecamp prompt and a push the morning after
- [x] Points and leaderboard, with circle events hidden from people outside the circle; chefs and sous chefs per night at campouts, hosts at parties and get-togethers
- [x] Answers on your events: a push to an event's maker when someone answers or changes their answer (on by default), and "who's seen it" on the event page for its maker
- [x] Chat tidy-up (asked Dec 8): messages tinted with each person's colour, "Seen by" under the newest message, Circles gets its own phone tab, Basecamp lists new messages in Pack chat and circles; initials no longer vanish in the dark look
- [x] Trip reports (asked Dec 10): written from a past event's page (takes its kind, date, place and who can see it; one per event) or for a trip that wasn't an event (Everyone or a circle, like an album); one writer, comments from anyone who can see it; the story, a star rating, stats (miles, gain, time, how hard), conditions (road, trail, snow, water, bugs, crowds) and what was caught or found; photos go inside the story where the writer puts them, new from the phone or picked from the event's photos (they're kept in the event's album, or a standalone report's own album); 5 points for writing one (admins can change it); a push for new reports and for comments, each with its own switch on Profile; unread dots on Reports and More; on Basecamp, the newest reports and a nudge to write one for a recent event you were at
- [x] Photos in chat and in trip report comments: up to 10 a message; an event chat's photos also go in the event's photos; Pack and circle chat photos stay in the chat
- [x] Chat extras: older messages load as you scroll up, 50 at a time, like Signal (unread markers came with unread dots)
- [x] Take points off your own total (asked Dec 10, for test content): Remove on each item under "Your points" on the leaderboard, Count again to put it back; only your own, and a no-show always counts
- [x] Chat box grows with what's typed, up to 5 lines, then scrolls (GROW_MAX_ROWS in src/components/auto-grow-textarea.tsx)
- [x] Fit and finish, part 3 (asked Dec 10): the same five main places on phones and computers (Basecamp, Events, Circles, Reports, Chat), then More: a page on phones, a drop-down on computers (Spots, Photos, Members, Leaderboard). Trip reports took Spots' tab (user's call)
- [x] Phone polish, round 1 (asked Dec 11): Profile settings as cards that open in place, each with a one-line summary; circle settings and the leaderboard rules (rewritten in plainer words) closed until opened; circle pins green in every look (they were black in Campfire, blue in Alpine); the new-event date and time boxes in two even columns that fit a phone; Members rows laid out like circle rows; Profile wording
- [ ] GPS tracks on trip reports (asked Dec 10): the route from a phone or a watch, on the report's map. Not started; see open question 9

## Sharing events with outsiders (asked Dec 5)

Any event (circles too) gets a public link, and members can email invites to people outside the Wolfpack. Outsiders ("guests") see the event, RSVP with their name and email, and use the bring list. Mainly for parties and get-togethers.

- [x] Public share link on every event, with a Share button (part 1)
- [x] Guest page: the event, RSVP with name and email, bring list; a confirmation email with their own link (part 1)
- [x] Email invites with a personal link (name and email filled in), from "<member> via Wolfpack" (part 2)
- [x] Saved contacts for the next invite (part 2)
- [x] Guest emails: changes, cancellation, day-before reminder, with a stop link for one event or all Wolfpack emails (part 2)

Answered Dec 5:

- Anyone who can see an event can share it (copy the link or send invites). The event's maker and admins can turn the link off or replace it.
- Outsiders see first names only in who's coming ("Scott, Jay + 4 guests"): no last names, pack names or photos.
- Saved contacts belong to the member who saved them; nobody sees anyone else's.
- Guests get a confirmation with their own link to change their answer, then changes, cancellation and a day-before reminder, each with a one-click unsubscribe.

Confirmed Dec 5 (the rest of this list are my defaults, built in part 1):

- Invites come from "Scott Balikian via Wolfpack <invites@mail.wolfpackindustries.club>" with replies going to the member's own email. The `mail.` part is the address Resend is already set up for; a plain `@wolfpackindustries.club` address needs the main domain added in Resend (a few DNS records).
- Guests can say how many people they're bringing ("+2").
- Guests can claim bring-list items and add new ones.
- Guests don't see chat, photos, carpools or points; a circle's name is hidden from them.
- Members see guests in who's coming, marked as guests; the maker gets the answer push for guests too.
- Guest RSVPs close when the event starts, like members'. Guests don't check in or get points.
- The public link only shows the one event. A spam trap and a cap on RSVPs per link keep bots out.

## Later (not in v1)

- Google sign-in, limited to emails that were already invited
- Private one-to-one messages
- Maybe: replies to a specific chat message (a thread under it, or a quoted reply), with unread dots for replies to you. Not decided; chat is one stream per room for now.

## Open questions

1. ~~Who besides Scott should be an admin?~~ Answered Dec 5: Scott has a backup admin and may add others; admins make other admins on the Members page.
2. ~~Can members invite others, or only admins?~~ Answered Dec 5: admins only for now (how it's built).
3. ~~Which domain for the site and for sending email?~~ Answered: wolfpackindustries.club.
4. ~~Is 500 MB / 10 minutes per video OK?~~ Answered Dec 5: not sure video is needed, so video is on hold.
5. ~~Should secret circles be completely invisible to people outside them?~~ Answered Dec 5: yes (how it's built).
6. ~~Is "Wolfpack" the site name, and which logo?~~ Answered: Wolfpack, with the wolf-and-moon badge (confirmed Dec 3).
7. ~~Is there a prize for the yearly winner?~~ Answered: no real prize, just a gag one Scott hands out himself (nothing for the site to do). Point values agreed Dec 4 and built (they're in the `point_values` table, so they can change without new code):
   - Showing up (checked in): hike, fishing trip or mushroom hunt 10; camping 20; party, get-together or other 5.
   - Making the event 5; hosting a party or get-together 20; campout chef 10 a night, sous chef 5 a night.
   - Driving 2 per rider and bringing a bring-list item 1 (only if you checked in).
   - No-show: said I'm in, then no "I was there" by the time check-in closed, −5. Maybe or "Can't" before it starts costs nothing.
   - Honor system: you check yourself in (the event's maker or an admin can check others in), and anyone names chefs, sous chefs and hosts.
   - Answered Dec 4: the leaderboard is per year (a tab for each year, no all-time), and admins edit the point values on the leaderboard page. A change applies to every year, past ones too.
8. ~~Are free OpenStreetMap tiles enough, or do we want a paid map provider?~~ Answered Dec 5: free is good for now.
9. GPS tracks (asked Dec 10): which watches and tracking apps does the pack use (Garmin, Apple Watch, Strava, AllTrails, Gaia...)? A web page can't keep recording with the phone's screen off, so the likely way is uploading the GPX file those apps export, which would also fill in miles, gain and time. Should the first and last bit of a track be trimmed so it doesn't show where someone lives?
