# Ski Resort Builder — Design Document

> Status: **concept / pre-production.** Nothing is built yet. This is the agreed design, to be refined before the first prototype.

## 1. Pitch

A cozy, low-poly, isometric **tycoon game for mobile**. You're given a freshly generated mountain and an empty valley. You draw lifts and trails, run the resort through the day and season cycles, and grow a ski town below. The heart of the game is watching skiers use what you built, and seeing them get better over the years.

## 2. Pillars

1. **Watching it live.** Skiers visibly choose routes, queue, fall, improve and come back. Your layout decisions show up on screen.
2. **The mountain is the puzzle.** The terrain is given, not sculpted. The skill is reading the slope and placing lifts and trails well.
3. **A yearly rhythm.** Summer is calm planning and building; winter is busy operating. The year never feels flat.
4. **Cozy, but with stakes.** Soft visuals and a relaxed pace, but money is real and bankruptcy is possible.

## 3. Platform & tech

- **Target:** mobile (touch first), isometric camera, low-poly 3D.
- **Phase 1:** web (Three.js), installable as a web app on phones. Fastest to build and test.
- **Phase 2 (if it works):** rebuild in Godot for native mobile.
- **Architecture rule:** keep the **simulation** (skiers, routing, money, snow, staff, time) completely separate from **rendering and input**. The sim is plain logic with no graphics code mixed in, so the web version acts as a reference implementation for the Godot rewrite.

## 4. Core loop

**Build → guests arrive → they ski, spend and rate you → you earn → you expand → bigger crowds create new problems → build again.**

### Time
- Real-time, with **pause and 1× / 2× / 3× speed.** A game starts paused so you can set prices and upgrades first.
- **Day cycle:** lifts open in the morning, peak midday, après in the afternoon, optional night skiing, then overnight grooming and snowmaking.
- **Season cycle:**
  - **Summer / fall (building season):** no skiers. Clear trails, build lifts, expand the town, plan. Small summer income (hiking, mountain biking, events).
  - **Winter (operating season):** the mountain is open. React to storms, powder days, holiday crowds, lift lines, injuries and thin snow years.
  - **End of season:** report card covering visitors, revenue and reputation, plus progress toward milestones.

## 5. The mountain

- **Generated fresh each game** from a seed, shaped by the chosen **biome preset**.
- Terrain is **given, not editable.** The player can clear trees along trails and lift lines (this costs money).
- **Biome presets** (each changes terrain, snow, weather and economy):

| Preset | Character | Twist |
|---|---|---|
| Rockies | Big, dry, high | Excellent powder; long runs |
| Alps | Steep, high-altitude glaciers | Avalanche control is very important; glacier skiing late in the season |
| East Coast hill | Small and icy | Snowmaking is essential. Works as the tutorial or as hard mode |
| Pacific Northwest | Heavy wet snow, dense forest | Lots of tree clearing; rain risk at the base |
| Hokkaido (Japan) | Constant light powder | Onsen attraction in town; powder-chasing guests |
| Scandinavia | Low mountains, short winter days | Night lighting is almost required |
| Andes (South America) | Huge and remote | Few day-trippers, so lodging drives the economy |
| Southern Alps (New Zealand) | Small, rugged club fields | Steep access roads; rope tows are very useful |

- **Southern Hemisphere presets** (Andes, Southern Alps) use **inverted seasons:** winter, and the operating season, runs roughly June–September. The gameplay structure is the same; only the calendar flips.

## 6. Building the mountain

### Lifts
- Placed with **two taps**: bottom station, then top station. The game checks the line is buildable and shows cost, capacity and ride time.
- Lift types (progression): **rope tow → T-bar → fixed chair → high-speed chair → gondola.**
- **Add another stop:** extend a lift up or down along its line; the old end becomes a mid-station where skiers can board or get off. Pricier than a separate lift of the same length, but it keeps one line and one ride. Up to two mid-stations.
- Lifts need staff (operators) to run.

### Trails
- **Drawn with a finger** down the slope.
- Trails can **start from other trails and branch off them**, forming a network rather than separate lines.
- **The game works out difficulty** (green / blue / black / double black) from the steepest sustained section of the slope. You shape difficulty by where you draw.
- Settings per trail: open/closed, groomed/ungroomed, snowmaking, night lighting.
- Special terrain (later): terrain park, glades (gladed tree skiing), bowls.

### Upgrades (per structure)

Every lift, trail and building can be upgraded on its own. Tap it, and its card shows the available upgrades with their cost, what they improve and the extra daily upkeep. Each tier looks different on the mountain.

- **Upgrading takes time:** the structure closes for the rest of the day and reopens upgraded the next morning. Once seasons exist, big upgrades (e.g. a gondola) become summer-only projects.
- **Unlocking:** mostly just money. Better tiers can be locked behind **research**, and the top tiers also need a **milestone or reputation** level.
- **Lifts** keep their line and stations: double chair → quad chair → high-speed quad (research) → gondola (research + 4-star reputation). Gondolas will keep running in storms once weather exists. Add-ons later: covered bubble, night lighting.
- **Trails:** grooming (none / occasional / nightly, where nightly needs research), widening (less crowding), safety nets (research; fewer injuries), regrading (research; earthworks that take a few degrees off the steepest pitch, so a near-green blue can become a real green). Snowmaking and lighting come with their own build steps.
- **Buildings:** the base lodge goes warming hut → lodge → grand lodge (milestone). More lunch seats, more spending per guest, better mood. Future town buildings get tiers the same way.
- Upgrades add upkeep, so over-upgrading can drain the bank. The payoff is happier guests, more of whom come back.

### Research

- One project at a time. It costs money up front and finishes after a few days.
- Projects unlock upgrades (detachable grips → high-speed quads, snowcat fleet → nightly grooming, safety netting, earthworks → regrading, gondola cabins → gondolas).
- Some projects need a milestone or reputation level before they can start.

## 7. Skiers (guests)

- Each guest has: **skill level, budget, preferences** (groomers, powder, park, trees, après), **mood**, and **energy**.
- They plan routes through the lift and trail network based on skill and preference. Ending up on terrain too hard for them causes falls, injuries and bad moods.
- **Skiers improve.** Time on the slopes and **ski school** raise their skill. Returning guests remember the resort, so a good beginner area now grows tomorrow's advanced crowd.
- Guest types: day-trippers, weekenders, week-long vacationers, locals with season passes.
- **Tap a skier to inspect them:** name, skill level and progress, mood and why, preferences, current plan (which lift or trail next), money spent today, and whether they're a returning guest.
- Guests spend on tickets, rentals, lessons, food, shopping, lodging and attractions.

## 8. Mountain systems

- **Weather and snow:** snowfall, snow depth per trail, melt and ice. Storms bring powder days but can close lifts.
- **Grooming:** overnight groomer runs improve conditions; needs groomers (staff) and machines.
- **Snowmaking:** costs water and power; saves thin years and is essential in some biomes.
- **Lift lines:** capacity is the main bottleneck, and long waits hurt guest mood.
- **Avalanche control:** steep terrain stays closed after storms until patrol clears it. Doing it well opens your best runs on powder days.
- **Ski patrol and injuries:** patrol responds to injuries. Slow response or too many injuries hurt your reputation.
- **Night skiing:** lighting upgrade for trails and lifts; extra revenue.

## 9. Staff

- Roles: lift operators, groomers, ski patrol, instructors, snowmakers, town and lodge workers.
- **Housing rule:**
  - Your **first 2 staff** do not need housing.
  - Once you hire a **3rd**, **all** staff need beds in town.
  - This is intentional: it's the moment the town stops being optional.
  - **Unhoused staff** work slower and, if they stay unhoused, eventually quit. A warning shows while they're unhappy, so you have time to build beds before you lose them.

## 10. The ski town

The valley below the mountain, competing for limited flat land and budget with parking, base lodges and lift bases.

- **Housing:** staff housing (required, see above) and guest lodging (brings overnight and multi-day guests who spend much more).
- **Food and drink:** cafés, restaurants, après bars.
- **Shops:** rentals, ski shop, souvenirs.
- **Attractions:** ice rink, spa or onsen, tubing hill, events.
- **Resort services:** base lodge, ticket office, ski school, parking, patrol HQ, groomer garage.

## 11. Economy & failure

- Income: lift tickets, season passes, rentals, lessons, town businesses, lodging, summer activities.
- Costs: construction, upgrades, research, staff wages, power and water, maintenance, upkeep, loan repayments.
- **Every price** is set by the player: tickets, passes, lunch, parking, rentals, lessons, après, skating and rooms. Each has a fair value that rises with reputation; overcharging means fewer buyers and grumpier guests, undercharging buys goodwill.
- **Ticket price** is set by the player. Guests judge it against the resort's reputation: overpriced tickets mean fewer visitors and grumpier ones, while a bargain draws crowds.
- **Reputation** (stars) follows guest happiness over the last few days and drives how many guests come.
- **Bankruptcy** ends the game, **with one rescue loan:**
  - The first time you'd go bankrupt, a loan kicks in automatically and saves you.
  - Repayments are taken from income each season.
  - Starting numbers (to be balanced in playtesting): the loan clears your debt and adds enough cash to run one more season, and is repaid over about 3 seasons with modest interest.
  - It can only happen once. A second bankruptcy ends the game.

## 12. Goals

- **Endless play with milestones** (e.g. first 100 daily visitors, first gondola, a five-star rating, a full ski town, surviving a thin snow year).
- Milestones can unlock new lift types, buildings and features.

## 13. Look & feel

- **Mostly fixed** isometric camera with pinch to zoom and drag to pan. It can swing 45° left or right of the main angle, no further. Mountains are generated and lit so the skiable face points toward the camera, and trees and buildings fade out when they hide a skier or a trail.
- Low-poly, soft colors, warm lighting at dusk, snow particles, little skiers with visible personality.
- Calm, cozy music; ambient lift and wind sounds.

## 14. Build order

1. **Prototype:** generated mountain, lifts, trails with calculated difficulty, skiers riding them. *If watching skiers isn't fun, fix this before anything else.*
2. Money, guest mood and the day cycle.
3. Season cycle (summer building, winter operating). *Built: 20 ski days per winter, 7 building months per summer, holidays, season passes, summer-only projects, a winter construction premium and a season report. See the README for details.*
4. Snow, weather, grooming, snowmaking. *Built: daily weather with a forecast, snow years, an elevation-based snowpack with melt, per-trail surfaces, powder days, wind holds, ice after thaws, grooming schedules and snowmaking. See the README.*
5. Staff and the town (including the housing rule). *Built: five staff roles with wages, the housing rule (unhoused staff work at 70% and quit after 5 ski days), staff cabins and dorms, a rental shop, ski school, café, après bar, ice rink and inn on the valley floor. See the README.*
6. Patrol, injuries, avalanche control, night skiing. *Built: a ski patrol role, patrol huts at lift tops, injury response with toboggan rescues (or a slow valley ambulance with no patrol), avalanche closures after big snowfalls with patrol control work, remote exploders, open-without-control and slides, and night skiing with lit lifts and trails, night tickets and a power bill. See the README.*
7. Biome presets, milestones, polish.

## 15. Open questions

- None blocking the prototype. Balance numbers (prices, wages, loan size, skier improvement rate) will be tuned in playtesting.
