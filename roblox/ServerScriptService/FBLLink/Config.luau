--!strict
-- FBL account link settings. ModuleScript named "Config" inside the FBLLink folder in ServerScriptService.
-- This lives on the server only, players can never read it.

local Config = {
	-- Where the league server is running.
	--   Studio play-test on your own PC:  "http://localhost:3000"
	--   Private/live server:             your public https URL, e.g. "https://fbl-league.up.railway.app"
	BaseUrl = "http://localhost:3000",

	-- Name of the secret that holds GAME_API_KEY (Experience Settings > Security > Secrets).
	SecretName = "fbl_game_key",

	-- Studio-only fallback when the secret isn't available in a local play-test.
	-- Paste GAME_API_KEY here while testing, and clear it before you publish. It is ignored in live servers.
	StudioFallbackKey = "",

	-- Pop the link card open automatically for players who aren't linked yet.
	ShowOnJoin = true,

	-- How often (seconds) the server checks whether waiting players have run /link. One request covers everyone.
	PollSeconds = 3,
}

return Config
