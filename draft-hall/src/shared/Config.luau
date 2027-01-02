--!strict
-- FBL draft hall: all the settings in one place. Save, then press Play. Teams, logos and jerseys are in Teams.
-- Most of this can also be changed live on the admin panel; what's here is what a new draft starts with.

return {
	-- What the big screen says.
	Event = {
		League = "FBL",
		Title = "FBL DRAFT",
		Subtitle = "FLICKBALL LEAGUE",
		Logo = "", -- Roblox image ID for the league logo. Empty = "FBL" in the league yellow.
		Ticker = "Welcome to the FBL Draft", -- first item on the strip along the bottom
	},

	-- Who can do what. Use Roblox user IDs (they never change), in { }, separated by commas.
	Access = {
		-- Admins: everything. Run the draft, pick for any team, undo, change the order and the screen.
		Admins = {
			26400141, -- GoatedErik
		},
		-- Hosts: control the screen and reveal picks (for announcers), but can't make or undo picks.
		Hosts = {},

		-- Ranks in the league's Roblox group that count as admin or host. 255 is the group owner. nil = don't use ranks.
		GroupId = 1179765 :: number?,
		AdminRank = 255 :: number?,
		HostRank = nil :: number?,

		-- The league's admin commands (Adonis) are in this place too, with the league's own admin list. Anyone with at least
		-- this level there is a draft admin as well: 100 = moderator, 200 = admin, 300 = head admin. nil = keep them apart.
		CommandLevel = 200 :: number?,

		-- Team owners get the draft room: scout players any time, and pick while their team is on the clock.
		-- Owners come from the league server once it's connected, plus anyone listed in Teams.
		OwnersCanPick = true,
		CoachesCanPick = true, -- head and assistant coaches can pick too
		-- Whoever owns the place, or tests it in Studio, is an admin.
		PlaceOwnerIsAdmin = true,
		StudioIsAdmin = true,
	},

	-- The invisible door at the top of the stairs. Owners, coaches, players, everyone who can be drafted (signed up or on
	-- the board), admins and the staff below walk through; anyone else stays there and is told how to sign up. Admins can
	-- switch it off or let in a guest on the panel's Doors tab.
	Doors = {
		Enabled = true,
		-- League staff: this rank or higher in Access.GroupId, and the league's Board of Directors by user ID.
		StaffRank = 11 :: number?,
		Staff = {
			22786522, 211297549, 32740509, 15374770, 14694971, 49952478, 14094651, 67934072, 26400141, 23577805, 19660758, 91907723,
			41779642, 39966962,
		},
		-- If the league server can't be reached when a server starts, everyone may walk in after this many seconds, so a
		-- draft is never locked out. If it goes away later, the last list it sent is used.
		OpenAfterSeconds = 30,
	},

	Draft = {
		Rounds = 4,
		Snake = true, -- true: the order flips every round. false: same order every round.
		SecondsPerPick = 90,
		WhenTimeRunsOut = "wait", -- "wait" (stay on the clock), "skip" (move on), or "auto" (the top player left on the owner's saved list, or else the best rated). Also on the panel's Order tab.

		-- First-round order, by team Code. This one is the reverse of the Test Season 0 standings.
		-- Once the league server is connected, folded teams are taken out and new teams are added at the end.
		Order = { "EDM", "NOR", "PHX", "PHI", "KYO", "TOR" },

		-- Players can rank the three teams they'd most like to be drafted by. Owners, coaches and admins see that in
		-- Scouting; nobody else is sent it. While practising, and only until the league has real answers, true makes some
		-- up so there's something to look at. They are marked SAMPLE. Never used in live mode.
		SampleChoices = true,

		-- The live lottery on stage. How many balls each team has is set on the panel's Lottery tab; it starts at one each,
		-- so every team has the same chance.
		Lottery = {
			FirstBallIsLastPick = false, -- false: the first ball drawn is pick 1. true: it's the last pick, saving pick 1 for the end.
			SecondsToStart = 25, -- before the eyes close by themselves
			SecondsToGrab = 30, -- before a ball is taken by itself
			SecondsToShow = 6, -- how long the banner is held up
			Voice = true, -- read each banner out loud with Roblox's text-to-speech
			VoiceId = "1",
		},

		-- What players can choose from as their preferred position. Until they do, it's worked out from their games.
		Positions = { "Goalkeeper", "Offense", "Defense", "Anywhere" },

		-- Who is on the board. "everyone": free agents from the last three seasons, plus anyone who linked their Discord.
		-- "registered": only free agents who linked their Discord (needs the league server).
		Eligible = "everyone",

		StarCap = 25,
		EnforceCap = true, -- refuse picks that put a team over the cap (admins can override per pick)

		-- "league": rosters and free agents from the last league data (or live, once the league server is connected).
		--             With the league server connected, rosters are always the league's.
		-- "empty":  every team starts with only its owner, and everyone else on those rosters can be drafted too.
		StartingRosters = "league",
	},

	-- What happens when a pick is made.
	Reveal = {
		SuspenseSeconds = 5, -- how long "THE PICK IS IN" shows before the name
		WaitForHost = false, -- true: hold the name until an admin or host presses Reveal
		ShowPickSeconds = 14, -- how long the player's card stays up before the screen goes back to the clock
		ShowRoundSeconds = 9, -- after the last pick of a round: how long that round's picks are shown. 0 = not at all
		Confetti = true,
		Lights = true, -- hall lights change to the team's colors
		Jets = true, -- smoke jets along the stage
		OwnerOnStage = true, -- the team's owner walks up when their pick is in and holds up the jersey with the player (or their avatar). Then everyone goes back.
		PhotoSeconds = 8, -- how long they hold the jersey up, standing still
		StageAvatar = true, -- the player's real avatar rises on stage in the team's jersey
		AvatarScale = 2,
		AvatarBody = "R15", -- body for the posed avatars on the big screen and the stage. "R6" gives blocky arms without elbows.
		AvatarAnimation = 0, -- a looping animation for the one on stage instead of a pose (made for AvatarBody). 0 = pose
	},

	-- The team sections on the floor.
	Sections = {
		TeamSeatsOnly = true, -- only the team (and admins) can sit in its section
		HandOverStuds = 12, -- how close a player must be to be handed a jersey
	},

	-- The three screens. Main can be: title, clock, order, lottery, board, available, team, player, pick, round, recap, message, image, off
	-- Left and right can be: queue, recent, best, roster, callers, off
	-- To add your own, copy a module in the Scenes folder and change it. The panel lists whatever is in there.
	Screen = {
		Main = "title",
		Left = "queue",
		Right = "best",
		FarLeft = "roster", -- the two further round
		FarRight = "recent",
		ShowTopBar = true,
		ShowTicker = true,
		AutoScenes = true, -- switch to the clock when the draft starts and after every pick
		Brightness = 1,
	},

	Theme = {
		Accent = "#FBE30C", -- the FBL ball yellow
		Background = "#F2F1ED", -- warm white, like newsprint
		Panel = "#FFFFFF", -- cards and table rows
		PanelLight = "#E7E5DF", -- quiet buttons and tabs
		Line = "#D6D4CD", -- the thin lines in tables
		Dark = "#1B1D22", -- header bars and the clock
		Text = "#15171C",
		Muted = "#5B5F68",
		Good = "#1E7F4A",
		Bad = "#C8202F",
		Font = "rbxasset://fonts/families/Oswald.json", -- headlines, names and numbers
		BodyFont = "rbxasset://fonts/families/RobotoCondensed.json", -- everything smaller
	},

	-- Sound IDs. Built-in Roblox sounds to start with; paste your own as "rbxassetid://123". "" = silent.
	Sounds = {
		PickIn = "rbxasset://sounds/bass.wav",
		Reveal = "rbxasset://sounds/victory.wav",
		Tick = "rbxasset://sounds/clickfast.wav", -- last 10 seconds
		Jersey = "rbxasset://sounds/bass.wav",
		TimeUp = "rbxasset://sounds/electronicpingshort.wav",
		Music = "", -- loops quietly between picks
		MusicVolume = 0.25,
	},

	-- The league server: owners, rosters, free agents and all-time stats, straight from the league database.
	--
	-- Mode "practice": reads the real league, but this place can't change anything in it. Draft as often as you like;
	--                  practice picks stay here, and the screens say PRACTICE.
	-- Mode "live":     draft night. Every revealed pick goes to the league database, Discord and the website right away.
	--
	-- Testing in Studio is always practice, whatever this says.
	-- The key is never in a script: add a secret named fbl_game_key on the Creator Dashboard. Without it the hall runs
	-- on the league data it was built with.
	Backend = {
		Enabled = true,
		Mode = "practice",
		BaseUrl = "https://pha-league-server-production-19293b7d.up.railway.app",
		SecretName = "fbl_game_key",
		RefreshSeconds = 20,
	},

	-- Change this for each new draft, so it starts fresh instead of picking up the last one.
	SaveName = "fbl-draft-1",
}
