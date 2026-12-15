# Ski Resort Builder

A cozy, low-poly isometric ski resort tycoon for mobile. See [DESIGN.md](DESIGN.md) for the full concept.

## Prototype

What's in it so far (build steps 1 to 6 of the design, plus parking, buses and walking paths):

- **Title screen and new-resort setup:** name your resort, pick one of six map types (classic peak, big mountain, gentle hills, long ridge, twin peaks, steep alpine) with a live preview, choose a map number, and set the rules: tycoon or free play (no money), starting cash, what happens when you go broke, upgrades earned or all unlocked, guest numbers, skier skill mix, injuries and day length
- **Seasons:** each year is a 20-day ski winter (early December to April) and a 7-month summer.
  - A new resort starts in September with three months to build before opening day ("Skip to opening day" if you're keen).
  - Summer has no skiers; months tick by in about 12 seconds each. Lifts earn a little from hikers and bikers and cost a reduced upkeep. Upgrades bought in summer finish at month end without closing anything.
  - Gondolas, the grand lodge and earthworks are summer-only projects; new lifts cost 40% more to build in winter.
  - Winter has quiet early and late days and holiday crowds (Christmas, February break, spring break), and ends with a season report.
  - **Season passes** go on sale on opening day to guests who enjoyed past visits (you set the price). Holders skip day tickets but come back far more often.
  - The snow melts upward through spring, the mountain greens up, turns golden in the fall, and the snow creeps back down before opening day.
  - Southern Hemisphere calendars (winter June to October) are built in, ready for the biome presets. The **Endless winter** rule turns seasons off.
- **Weather and snow:**
  - Every ski day has weather (bluebird, cloudy, snowing, storm or a warm spell) and a forecast for tomorrow, shown in the day wrap-up. Each winter is a thin, normal or big snow year (the **Snow** rule sets the odds: Reliable never deals a thin year).
  - The snowpack is deeper higher up and melts from the bottom in warm weather and in spring; in a thin year the lower slopes go bare. A trail under 12 cm closes.
  - Every trail has a surface: powder, corduroy, packed powder, moguls, ice, slush or thin cover. Good skiers love powder and struggle less on moguls; beginners sink in powder; everyone falls more on ice. Guests chase the conditions they like.
  - A storm night brings a **powder day** with extra crowds. Storms also put lifts high on the mountain on **wind hold** until noon. A warm spell followed by a freeze turns ungroomed runs to ice.
  - **Grooming** (none, every other night, nightly) turns moguls and ice into corduroy overnight.
  - **Snowmaking** is a trail upgrade. On nights colder than −2°C the guns add 12 cm (up to 100 cm) for a nightly water and power bill; switch them to Off on the trail card. Made snow melts slower than natural snow.
  - The lift ticket panel has a **Snow** tab with the snow report. The sky greys over and the snowfall follows the weather.
- **Starts paused:** a new or loaded resort waits for you to press play (or "Start the clock" in the hint), so you can set prices and buy upgrades first. Closing the menu or the resort panel goes back to whatever speed you had, paused included. Summer also starts paused after the season report; turn that off with the "When summer starts" rule or from the in-game menu.
- **Add another stop:** select a lift and choose "Add another stop", then tap the dashed line above its top or below its bottom. The old end becomes a mid-station where skiers get on and off, and trails can start or end there. It costs more per metre than a new lift (35% more, plus a flat $3,000), adds 30% to the lift's upkeep, and closes the lift for the rest of the day in winter. Up to two mid-stations per lift.
- **Save and load:** every resort autosaves at the end of each day (and when you leave for the main menu or the app goes to the background); save any time from the menu. The title screen has Continue and a Load game list with delete. Saves live in the browser's localStorage, and when the game runs as a claude.ai artifact also in the player's private artifact storage, so they follow you between devices
- **Staff:** lift operators, groomers, snowmakers, ski instructors and service staff, hired and let go from the lift ticket panel's **Staff** tab. Wages are paid on ski days only (staff are seasonal).
  - Every lift needs an operator, plus one per mid-station; a lift without one stays closed. The lodge needs service staff once it's a day lodge (1) or grand lodge (3), and so do the town's shops.
  - Each groomer covers about 1.6 km of grooming a night and each snowmaker runs the guns on 3 trails; short-handed nights leave some trails ungroomed or without new snow.
  - A new resort starts with one lift operator and one groomer.
  - **Housing rule:** your first 2 staff live locally. Hire a third and *everyone* needs a bed in town (longest-serving staff get beds first). Staff without a bed work at 70% (lifts load slowly, less grooming) and quit after 5 ski days without one; the hint bar, Staff tab and day wrap-up warn you first.
- **The town:** tap **Town** and place buildings on the flat valley floor below the base (shaded blue), beside the road. They clear the trees on their lot and cost more in winter.
  - Staff cabin (4 beds) and staff dorm (12 beds).
  - Rental shop: beginners rent gear ($25) and start happier.
  - Ski school: beginners take lessons ($60) and improve much faster; hire instructors (8 lessons a day each).
  - Café: 20 extra lunch seats when the lodge is full.
  - Après bar and ice rink: guests stop on the way home, spend money and leave happier. The rink also draws a few more visitors. Summer-only project.
  - Inn (unlocked by 100 guests in a day): 16 rooms of overnight guests who pay $90 a night on top of their ski day, and fill some rooms in summer. Summer-only project.
  - Tap a building for its guests and takings today, or rename it; remove it with Remove.
- **Parking and buses:** most guests drive (about 2.5 to a car) and stay all day, so the lot caps how many can come. Once it's full, late drivers turn around, and regulars remember it.
  - Tap the lot to expand it: gravel lot (60 spaces) → paved lot (120, $10,000) → big lot (180, $22,000; unlocked by 100 guests in a day) → parking garage (300, $55,000; needs the Parking structures research, summer-only project). It grows sideways along the base area. Town buildings keep clear of that ground, and a lift station in the way blocks the expansion until you move it.
  - Research **Bus contracts** to run bus lines from the lot's card: Valley shuttle (60 seats a day), City coach (150; after your first winter) and Airport express (220; at 4 stars). Each has a one-off setup cost and a fee per ski day, and can be paused. Riders need no parking: some always take the bus, and the overflow from a full lot rides it when there are seats. Each line also brings 5–12% more guests. Buses drive the access road to a stop by the lot through the morning and afternoon.
  - Inn guests walk over from the inn and need no parking either.
- **Laying out the base:** a new resort starts by asking where the **ticket office** goes (anywhere flat in the shaded base area), then the **parking lot** (with a preview of the ground it grows into), then the **access road**. Tap points from the lot's gate across the valley floor; a tap near the map edge finishes the road there, and the bends are rounded off. Undo steps back, and **Use a suggested road** takes the game's own route when it fits. Roads can't climb steep ground or run through the lodge, the office, the lot or a lift station. Every guest stops at the office for a ticket before heading to the lifts. All three are fixed once placed.
- **Walking paths:** town buildings only open once a path links their door (the ring in front) to the base area, to another path, or to a linked building's door. Pick **Walking path** in the Town picker and tap from point to point; each stretch shows its length and cost first. After you build something that isn't linked yet, the game drops you straight into path drawing. Guests walk along the paths, and unlinked inns and staff housing don't count. Paths can't cross buildings, the office or lift stations, and they're refunded when removed.
- **Turn the camera:** the arrows on the right edge (or Q and E) swing the view 45° left or right of the main angle and back.
- **Ski patrol:** hire patrollers ($120 a day) in the Staff tab. They wait at a post and race to injured guests, treat them for a few minutes, then take them down to the first-aid post by toboggan.
  - The patrol's base post is a red hut beside the lodge. Add a **patrol hut** to any lift's top station ($4,000, from the lift's card) and a patroller stands by up there: help reaches guests high on the mountain in a few minutes instead of ten or more. Patrollers fill the highest huts first, then the base.
  - How an injured guest feels depends on how long they waited. With nobody on patrol, an ambulance comes up from the valley in 40 minutes, and the guest leaves miserable. The day wrap-up shows the average response time.
  - The Staff tab suggests one patroller per two lifts, plus one if you have avalanche terrain.
- **Avalanche control:** trails with a pitch of 28° or more, reaching above a quarter of the summit's height, are avalanche terrain (the trail card says so). After 12 cm or more of new snow overnight they start the day closed.
  - From 8 AM patrollers head up and clear them one at a time (about half an hour each), then reopen them, often to fresh powder. A patroller on avalanche work can't answer an injury, so a big snowfall stretches a small team. On the trail card you can put a trail **first in line**.
  - Research **Avalanche control systems** to install **remote exploders** on a trail: they clear it at 8:30 AM on their own.
  - Or **open it without control**: guests can ski it at once, but it may slide while they're on it. A slide catches whoever is on the trail, closes it for the day and knocks your reputation.
  - Gentle hills have almost no avalanche terrain; steep alpine maps have plenty.
- **Night skiing:** research **Night lighting**, then put lights on lifts and trails from their cards. Turn night skiing on in the Money tab, and set the **night ticket** in the Prices tab (about 55% of a fair day ticket is fair).
  - On night-skiing days the lit lifts and trails stay open until 8:30 PM. The unlit ones close at 4 PM as usual.
  - Evening guests arrive from about 3:45 PM on night tickets, and about 30% of day guests stay on. More lit trails (up to 3) draw more evening guests.
  - Every lit lift and trail draws power on those evenings. The sky darkens, the lamps come on and the lit runs glow.
- **Rename anything:** the resort, every lift, trail, the lodge, town buildings, staff and any skier (the pencil on each card)
- `?seed=123&map=alps` in the URL skips the title screen and opens that mountain directly
- **Lifts:** tap the bottom station, then the top
- **Trails:** drag from a lift top or an existing trail down to a lift, another trail, or the valley.
  Difficulty is worked out from the steepest section of the line you draw.
  Trails can branch off and merge into other trails.
- **Skiers** with skill levels and preferences. They pick lifts and runs that suit them, queue, ride, fall, take lunch, improve, and come back on later days
- Tap a skier to see their skill, mood, energy and thoughts, and follow them around
- Day cycle with pause and 1×/2×/3× speed, plus an end-of-day summary
- **Money:** lifts and trails cost money to build; every guest buys a lift ticket and may buy lunch; lifts, the lodge and grooming have daily bills
- **Prices for everything:** the resort panel's **Prices** tab sets the lift ticket, season pass, night ticket, lodge lunch, parking (per car; free to start) and the price at each kind of town building: café lunch, ski rental, lessons, après, skating and inn rooms. The building, lodge and parking cards have their own price steppers too.
  - Each price has a **fair** value that rises with reputation (list price at 2.5 stars). Charge more and fewer guests buy, and those who do grumble; at double the fair price almost nobody buys. Charge less and a few more buy and leave happier. Fair is roughly where profit peaks, and the mood hit of overcharging costs reputation over time.
  - Guests who find lunch too dear bring sandwiches (a small mood dip, counted in the day summary). Parking is paid once per car (about 2.5 guests); bus riders and inn guests skip it, and free parking draws a few more drivers. A lodge upgrade raises the lunch price in step with the bigger menu.
- **Moving things while placing:** drag the green lot of a building you're placing to fine-tune it before you build. When drawing a walking path, drag out a stretch from the start ring, and drag either ring of a planned stretch to adjust it.
- **Moving buildings:** a town building's card has **Move**: drag it (or tap) to a new spot and pay a quarter of its build cost plus any trees in the way. Guests inside head back to the base; you may need a new path to its new door.
- **Reputation** (stars) follows how happy guests are when they leave. Together with your ticket price it sets how many guests come
- **Upgrades per structure:** tap a lift, trail or the lodge. Lifts go double → quad → high-speed quad → gondola; trails can be groomed, widened, netted and regraded; the lodge grows from a warming hut to a grand lodge. Upgrades close the structure for the rest of the day
- **Research** (one project at a time) and **milestones** unlock the top tiers
- **Bankruptcy:** run out of money once and the bank rescues you with a loan; run out again and it's game over
- Tap the cash at the top for finances, prices, staff, the snow report, research and goals

## Run it

```sh
npm install
npm run dev      # open the printed URL on your phone (same Wi-Fi) or desktop
npm test         # simulation tests
npm run build    # static build in dist/
```

## Code layout

- `src/sim/` is the simulation: terrain, lifts, trails, skiers and the clock. `save.js` turns a world into JSON and back (the terrain is regenerated from the map number). `seasons.js` is the calendar; `weather.js` is the weather, snowpack, trail surfaces and snowmaking; `staff.js` is hiring, housing and the daily rota; `town.js` is the town buildings and where they can go; `transport.js` is the parking lot and bus lines; `site.js` is where the ticket office, lot and access road can go; `paths.js` is walking paths and which buildings they link up; `patrol.js` is the ski patrol and avalanche control; `night.js` is night skiing; `prices.js` is what guests pay for everything besides the ticket, and how they react. `economy.js` holds every tunable price and unlock; `business.js` runs the money, upgrades, research, milestones and loan. Plain logic with no rendering code, so it can be carried over to Godot later.
- `src/render/` is the Three.js view, which reads the simulation state each frame.
- `src/input/` handles touch and mouse gestures, and `src/ui/` the on-screen interface.
