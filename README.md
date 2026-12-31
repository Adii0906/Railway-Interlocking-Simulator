# Railway Interlocking Simulator

A simple, interactive railway station simulator built with Next.js. It lets you play the role of a station operator: set routes, move and lock points, control trains, and observe signals and track occupation.

This project is for learning and demonstration only. It is not a certified railway control system.

## What it does

- Shows a station track diagram with main lines, loops, platforms, sidings, signals, and points.
- Lets an operator set routes from an entry signal to a platform or exit.
- Moves points and locks them to an active route.
- Clears signals only when the route is safe.
- Moves trains according to signals, track limits, and operator commands.
- Releases track sections behind a train as it leaves them.
- Rejects unsafe actions and explains why.

## How interlocking works

The station follows a few basic rules:

1. Choose an entry signal, such as `S1`.
2. Choose a destination, such as `PF2`.
3. Request the route.
4. The simulator checks for occupied tracks, conflicting routes, blocked roads, and points that need to move.
5. The points move and become locked in position.
6. When every required section is clear and every point is correctly detected, the entry signal can clear.
7. As the train travels, each track section is released after the train clears it.

The system also protects against unsafe operations:

- A point cannot move while a train is standing on it.
- A point cannot be changed while locked by a route.
- Two routes cannot use the same track or require opposing point positions.
- A signal stays at danger until its complete route is safe.
- A route being used by a train cannot be cancelled.

## Quick start

### Requirements

- [Node.js](https://nodejs.org/) 18 or newer
- [pnpm](https://pnpm.io/)

### Run locally

```powershell
pnpm install
pnpm dev
```

Open `http://localhost:3000`.

## Try the simulator

1. Press **Start**.
2. Click signal **S1**, then choose **PF2 Up Main**.
3. Press **Request route**.
4. Wait for the points to move and lock.
5. Watch the train leave the West, pass the cleared signal, and stop at PF2.

To try a refused route, set a route to **PF1** while WAP4-1 is standing there.

## Main controls

| Control | Purpose |
| --- | --- |
| Start / Pause / Resume | Start or stop simulation time |
| Reset | Restore the initial station state |
| Speed | Run the simulation at 1x, 2x, 4x, 8x, or 16x |
| Automatic routes | Automatically set routes for trains that have a destination |
| Set a route | Choose an entry signal and destination |
| Active routes | Cancel a route that is not yet in use |
| Trains | Add trains, assign destinations, hold trains, or apply an emergency stop |
| Live status | View point positions, signal aspects, and track occupation |
| Event log | Read what the interlocking accepted, rejected, or released |

## Understanding the diagram

- **Clear track:** no train is occupying the section.
- **Occupied track:** a train is standing or moving through the section.
- **Locked route:** the route and its points are reserved.
- **Dashed route:** a route is being planned or an overlap is held.
- **Red signal:** stop.
- **Yellow signal:** caution or divergence.
- **Green signal:** proceed.

Use the zoom and fit buttons in the lower-right corner of the diagram.

## Project structure

```text
app/
  components/       User interface panels and controls
  page.tsx          Main application screen
hooks/
  use-simulation.ts Connects React UI to the simulation engine
lib/
  audio/            Horn audio
  render/           Canvas drawing and diagram interaction
  sim/              Layout, trains, interlocking, and engine logic
tests/              Interlocking, movement, traffic, and safety tests
```

The most important files are:

- `lib/sim/layout.ts`: defines the track layout and derives routes.
- `lib/sim/interlocking.ts`: checks safety, locks points, clears signals, and releases routes.
- `lib/sim/engine.ts`: runs trains and coordinates the simulation.
- `lib/sim/train.ts`: defines train movement and stopping behavior.
- `hooks/use-simulation.ts`: connects UI actions to the engine.

## Available commands

```powershell
pnpm dev       # Start the development server
pnpm build     # Create a production build
pnpm start     # Run the production build
pnpm test      # Compile and run the test suite
pnpm lint      # Run lint checks
```

## Technology

- Next.js and React
- TypeScript
- Tailwind CSS
- HTML Canvas
- Node test runner
