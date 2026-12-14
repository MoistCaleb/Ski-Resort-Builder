# Ski Resort Builder

A cozy, low-poly isometric ski resort tycoon for mobile. See [DESIGN.md](DESIGN.md) for the full concept.

## Prototype

What's in it so far (build step 1 of the design):

- A freshly generated mountain each game (`?seed=123` in the URL to replay one)
- **Lifts:** tap the bottom station, then the top
- **Trails:** drag from a lift top or an existing trail down to a lift, another trail, or the valley.
  Difficulty is worked out from the steepest section of the line you draw.
  Trails can branch off and merge into other trails.
- **Skiers** with skill levels and preferences. They pick lifts and runs that suit them, queue, ride, fall, take lunch, improve, and come back on later days
- Tap a skier to see their skill, mood, energy and thoughts, and follow them around
- Day cycle with pause and 1×/2×/3× speed, plus an end-of-day summary

## Run it

```sh
npm install
npm run dev      # open the printed URL on your phone (same Wi-Fi) or desktop
npm test         # simulation tests
npm run build    # static build in dist/
```

## Code layout

- `src/sim/` is the simulation: terrain, lifts, trails, skiers and the clock. Plain logic with no rendering code, so it can be carried over to Godot later.
- `src/render/` is the Three.js view, which reads the simulation state each frame.
- `src/input/` handles touch and mouse gestures, and `src/ui/` the on-screen interface.
