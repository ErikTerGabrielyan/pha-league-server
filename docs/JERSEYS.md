# Jerseys

Code: `server/src/kits.js`. Data: `server/src/kits.json`.

The schedule decides what both teams wear. The home team wears home and the away team wears away. In a primetime game a team can choose its alternate or color rush until game time.

## When two jerseys look alike
`kits.json` has two lists:
- `kits`: the jerseys each team has in the arena. A team that isn't listed has home and away only.
- `alike`: jerseys that are too hard to tell apart, for every pair of teams.

If home and away look alike, the first of these that is clear is used:
1. the home team wears its alternate
2. the away team wears its own home jersey
3. the away team wears its alternate

With the six current teams this only happens when Kyoto are at home. Their pink and cream jersey is close to everybody's white away jersey, so they wear red. The order is `INSTEAD` in `kits.js`.

A team can't choose a jersey that looks like what the other team is wearing.

## Where the lists come from
Measured from the shirt pictures the arena uses, as the distance between the colors on the front and back of the shirt. Under 40 counts as alike. Northern's alternate against Phoenix home (purple on purple) was added by hand.

## Adding a jersey
Add the uniform to the arena first. Then add `alternate` or `color_rush` to the team under `kits`, and its look-alikes under `alike`. The arena's `nightlights` is `alternate` here. No team has a color rush in the arena yet.
