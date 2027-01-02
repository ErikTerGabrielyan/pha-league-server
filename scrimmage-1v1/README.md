# 1v1 scrimmage

Adds a 1v1 size to League Setup's SCRIMMAGE tab, so two people can try the rules. The two captains play each other without goalkeepers and without a draft. Every rule is on and nothing is reported or saved, like the other scrimmages. Rules about the goalkeeper need 2v2.

Patches `LeagueSetup`, `GameDirector.Main` and `LeagueSetupUI.Client`, with or without `scheduled-games/`. Build and test commands are at the top of `build.luau` and `test/run.luau`. `install.lua` is run once in Studio's command bar in a copy of the League Server and refuses the live place.
