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
5. Only Erik joins again and types `:team me refs` in chat (the Adonis admin command).
6. Erik types `/saves`, then `/restore` with the newest code. If it asks, type the same line again within 20 seconds. The score and clock
   should be right.
7. Erik types `:team me home`. They should be back in the game with their stats.
8. The friend joins. They should land on Away by themselves, with their goal in the stats.
9. Erik types `/resume`, still on Home. If it says a side is short, type it again. Play should start with a tip-off after 10 seconds.

If anything looks wrong, note the step and the code, and take a screenshot.
