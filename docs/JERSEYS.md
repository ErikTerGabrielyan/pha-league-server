# Jerseys

Code: `server/src/kits.js`. Data: `server/src/kits.json`.

The schedule decides what both teams wear. The home team wears home and the away team wears away. In a primetime game a team can choose its alternate or color rush until game time.

## When two jerseys look alike
`kits.json` has two lists:
- `kits`: the jerseys each team has in the arena. A team that isn't listed has home and away only.
- `alike`: jerseys that are too hard to tell apart, for every pair of teams.

Home and away are worn even when they look alike. With the six current teams that only happens when Kyoto are at home: their pink and cream jersey is close to everybody's white away jersey. Erik chose to keep it that way on January 1, 2027.

In primetime, a team can't choose a jersey that looks like what the other team is wearing.

## Where the lists come from
Measured from the shirt pictures the arena uses, as the distance between the colors on the front and back of the shirt. Under 40 counts as alike. Northern's alternate against Phoenix home (purple on purple) was added by hand.

## Adding a jersey
Add the uniform to the arena first. Then add `alternate` or `color_rush` to the team under `kits`, and its look-alikes under `alike`. The arena's `nightlights` is `alternate` here. No team has a color rush in the arena yet.
