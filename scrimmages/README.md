# Scrimmages

Changes League Setup's SCRIMMAGE tab and what it starts. Nothing in a scrimmage is reported or saved, as before.

- `one.luau`: a 1v1 size without goalkeepers, so two people can try the rules. Rules about the goalkeeper need 2v2.
- `clipboard.luau`: scrimmages use the clipboard and the bench like a league game.
  - Only the chosen size plus a goalkeeper is on the field. Extra players are shared out over the benches after the draft, and anyone put on a team later starts on the bench. In a 1v1 the extra players stay in Fans.
  - The draft's picks fill the boxes. The captains get 30 seconds to change them, and the game waits up to 2 minutes longer for a team with an empty box. 4v4 has a fifth box, 2v2 has three and 1v1 has one.
  - RESTART (same size and captains) and END work in every state of a scrimmage, for Team Owners and Refs, never in a league game.

Each file lists texts to find and what they become, for `LeagueSetup`, `LeagueClipboard`, `GameDirector.Main`, `LeagueSetupUI.Client` and `ClipboardUI.Client`. Build and test commands are at the top of `build.luau` and `test/run.luau`. `install.lua` is run once in Studio's command bar in a copy of the League Server. It refuses the live place and works with or without scheduled games and the earlier 1v1 installer.
