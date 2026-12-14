# Ski Resort Builder

A cozy, low-poly isometric ski resort tycoon for mobile. See [DESIGN.md](DESIGN.md) for the full concept.

## Prototype

What's in it so far (build steps 1 to 4 of the design):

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
- **Room for a town:** the map is 208 units across. The mountain keeps its size; the base area is a band at its foot, and the open valley beyond (with the access road) is kept free for the town in step 5
- **Rename anything:** the resort, every lift, trail, the lodge and any skier (the pencil on each card)
- `?seed=123&map=alps` in the URL skips the title screen and opens that mountain directly
- **Lifts:** tap the bottom station, then the top
- **Trails:** drag from a lift top or an existing trail down to a lift, another trail, or the valley.
  Difficulty is worked out from the steepest section of the line you draw.
  Trails can branch off and merge into other trails.
- **Skiers** with skill levels and preferences. They pick lifts and runs that suit them, queue, ride, fall, take lunch, improve, and come back on later days
- Tap a skier to see their skill, mood, energy and thoughts, and follow them around
- Day cycle with pause and 1×/2×/3× speed, plus an end-of-day summary
- **Money:** lifts and trails cost money to build; every guest buys a lift ticket and may buy lunch; lifts, the lodge and grooming have daily bills
- **Reputation** (stars) follows how happy guests are when they leave. Together with your ticket price it sets how many guests come
- **Upgrades per structure:** tap a lift, trail or the lodge. Lifts go double → quad → high-speed quad → gondola; trails can be groomed, widened, netted and regraded; the lodge grows from a warming hut to a grand lodge. Upgrades close the structure for the rest of the day
- **Research** (one project at a time) and **milestones** unlock the top tiers
- **Bankruptcy:** run out of money once and the bank rescues you with a loan; run out again and it's game over
- Tap the cash at the top for finances, ticket price, research and goals

## Run it

```sh
npm install
npm run dev      # open the printed URL on your phone (same Wi-Fi) or desktop
npm test         # simulation tests
npm run build    # static build in dist/
```

## Code layout

- `src/sim/` is the simulation: terrain, lifts, trails, skiers and the clock. `save.js` turns a world into JSON and back (the terrain is regenerated from the map number). `seasons.js` is the calendar; `weather.js` is the weather, snowpack, trail surfaces and snowmaking. `economy.js` holds every tunable price and unlock; `business.js` runs the money, upgrades, research, milestones and loan. Plain logic with no rendering code, so it can be carried over to Godot later.
- `src/render/` is the Three.js view, which reads the simulation state each frame.
- `src/input/` handles touch and mouse gestures, and `src/ui/` the on-screen interface.
