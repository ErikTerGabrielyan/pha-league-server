# Studio check of the new join menu

In a **copy** of Flickball Testing (place 96699571540327), in Edit, run `install.lua` in the command bar. It prints `installed`, adds `ServerScriptService.MenuBoard` and `ReplicatedStorage.MatchCenter`, and edits `StarterPlayerScripts.JoinMenu`. If the menu differs from the export, it stops without changing anything.

For made-up games in a play-test (Studio only, don't save it into the real place), run `test-board.lua` in the command bar first. Without it the panel says "NO SCHEDULE RIGHT NOW".

Check, on PC and an emulated phone in landscape:
1. The menu fits, nothing overlaps or is cut off. On PC the GAMES panel is beside the buttons. Resizing the window keeps it tidy.
2. The list scrolls. Two games are live, one has doors open, two are coming up, and there is one scrimmage arena.
3. JOIN, FRONT OFFICE and DRAFT HALL show "Travel only works in the published game." under the buttons. JOIN may instead ask to join the FBL group if the tester isn't in it.
4. PLAY, SPECTATE, LEAGUE SERVER and TUTORIAL work as before (set workspace attribute TestNoTeleport for the last two). With `TestFirstJoin` = true, the panel hides while Dr. Flick Monster asks, and comes back.
5. After PLAY the menu and the panel are gone, the camera and controls are back, and nothing new is in the output.
6. Delete `MenuBoardTest` during the play-test, on the server: within 70 seconds the panel says there's no schedule.

Only after publishing can these be tested: travel to the hub and hall, and the real feed.
