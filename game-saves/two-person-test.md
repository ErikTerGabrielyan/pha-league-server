# Trying game restore with two people

About 10 minutes, in the published private test copy, in the Roblox app. `small-games.lua` has to be on in that copy first, so that
one player a side is enough. **Erik** is the official. The **friend** is a player.

**Play a little**
1. Both join. Erik opens League Setup, puts themselves on Home and the friend on Away, picks both teams and presses Start.
2. The friend types `/restore`. It should say only officials can use game saves.
3. Once play is live, the friend scores. Keep playing for 15 seconds, then note the score and clock.

**Crash it**
4. Both leave, and Erik shuts the server down from the Creator Dashboard.

**Bring it back**
5. Only Erik joins again, and goes on the **Refs** team.
6. Erik types `/saves`, then `/restore` with the newest code. The score, clock and teams should be right.
7. The friend joins. They should land on Away by themselves, with their goal in the stats.
8. Erik types `/resume` twice. Play should start with a tip-off after 10 seconds.

Stop there. Home has nobody on it, so the game pauses at the next stoppage. That's expected.

If anything looks wrong, note the step and the code, and take a screenshot.
