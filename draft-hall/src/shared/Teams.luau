--!strict
-- FBL draft hall: every team. Change a color, logo or jersey here and the big screen, tables and jersey walls follow.
--
--   Logo       Roblox image ID, like "123456789". Empty = a crest with the team's letters in its colors.
--   Home/Away  the image IDs inside the shirt and pants (ShirtTemplate / PantsTemplate), not the catalog item IDs.
--   Owners     Roblox user IDs who can pick for this team when it's on the clock.
--
-- A team only takes part in the draft if its Code is in Config.Draft.Order (or an admin adds it on the panel).

return {
	{ Code = "PHI", Name = "Philadelphia Phantoms", City = "Philadelphia", Nick = "Phantoms", Primary = "#1E1E1E", Secondary = "#FF8C00", Logo = "",
		Home = { Shirt = 6233847417, Pants = 6235192210 }, Away = { Shirt = 6233900884, Pants = 6238048230 }, Owners = { 49952478 } }, -- owner: bobe_rt
	{ Code = "NOR", Name = "Northern Nightmares", City = "Northern", Nick = "Nightmares", Primary = "#1A1A1A", Secondary = "#0CFF00", Logo = "",
		Home = { Shirt = 3226808741, Pants = 3226810657 }, Away = { Shirt = 3250149742, Pants = 3250156335 }, Owners = { 314982376 } }, -- owner: JT2416
	{ Code = "KYO", Name = "Kyoto Kitsune", City = "Kyoto", Nick = "Kitsune", Primary = "#1B1B1F", Secondary = "#F26A2E", Logo = "",
		Home = nil, Away = nil, Owners = { 39966962 } }, -- owner: blondedkar
	{ Code = "EDM", Name = "Edmonton Elders", City = "Edmonton", Nick = "Elders", Primary = "#14382B", Secondary = "#D4AF37", Logo = "",
		Home = nil, Away = nil, Owners = { 343780622 } }, -- owner: zYoIo
	{ Code = "WPG", Name = "Winnipeg Snowpiercers", City = "Winnipeg", Nick = "Snowpiercers", Primary = "#0C3D7D", Secondary = "#00A6FF", Logo = "",
		Home = { Shirt = 5999281035, Pants = 5999274347 }, Away = { Shirt = 5999209420, Pants = 5999212518 }, Owners = { 207975668 } }, -- owner: Voccid
	{ Code = "PHX", Name = "Phoenix Prophecy", City = "Phoenix", Nick = "Prophecy", Primary = "#7700FF", Secondary = "#00C4FF", Logo = "",
		Home = { Shirt = 6000005549, Pants = 6000006293 }, Away = { Shirt = 6000005754, Pants = 6000006147 }, Owners = { 387251979 } }, -- owner: funnybear6
	{ Code = "TOR", Name = "Toronto Wizards", City = "Toronto", Nick = "Wizards", Primary = "#00B0F0", Secondary = "#FFFFFF", Logo = "",
		Home = nil, Away = nil, Owners = { 26400141 } }, -- owner: GoatedErik
	{ Code = "NYK", Name = "New York Knights", City = "New York", Nick = "Knights", Primary = "#2D2D2D", Secondary = "#717171", Logo = "",
		Home = { Shirt = 6755129507, Pants = 5991131942 }, Away = { Shirt = 6755130057, Pants = 5962162843 }, Owners = {} },
	{ Code = "HON", Name = "Honolulu Hydra", City = "Honolulu", Nick = "Hydra", Primary = "#E01B1B", Secondary = "#111111", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "VAN", Name = "Vancouver Ravens", City = "Vancouver", Nick = "Ravens", Primary = "#FF9900", Secondary = "#111111", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "DCO", Name = "D.C. Owls", City = "D.C.", Nick = "Owls", Primary = "#1F3A93", Secondary = "#E8E8E8", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "MTL", Name = "Montreal Devils", City = "Montreal", Nick = "Devils", Primary = "#C8102E", Secondary = "#FFFFFF", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "DET", Name = "Detroit Dynamite", City = "Detroit", Nick = "Dynamite", Primary = "#FF5A1F", Secondary = "#1A1A1A", Logo = "",
		Home = { Shirt = 4335793294, Pants = 4310150489 }, Away = { Shirt = 4341531269, Pants = 4335824758 }, Owners = {} },
	{ Code = "BAL", Name = "Baltimore Blackbirds", City = "Baltimore", Nick = "Blackbirds", Primary = "#2D2D2D", Secondary = "#FFD62F", Logo = "",
		Home = { Shirt = 5997559996, Pants = 5997560265 }, Away = { Shirt = 5997567161, Pants = 5997567424 }, Owners = {} },
	{ Code = "ATL", Name = "Atlanta Apes", City = "Atlanta", Nick = "Apes", Primary = "#7D7D7D", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 6001693951, Pants = 6001693216 }, Away = { Shirt = 6001694157, Pants = 6001693444 }, Owners = {} },
	{ Code = "MIA", Name = "Miami Flamingos", City = "Miami", Nick = "Flamingos", Primary = "#FF00FB", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 4341693158, Pants = 4341690112 }, Away = { Shirt = 4332455377, Pants = 4332466223 }, Owners = {} },
	{ Code = "MID", Name = "Midwest Musketeers", City = "Midwest", Nick = "Musketeers", Primary = "#2E7D32", Secondary = "#F5F5F5", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "CST", Name = "Coastal Crabs", City = "Coastal", Nick = "Crabs", Primary = "#FFCB8F", Secondary = "#FF0000", Logo = "",
		Home = { Shirt = 6951778792, Pants = 6951791354 }, Away = { Shirt = 6951779148, Pants = 6951778209 }, Owners = {} },
	{ Code = "WST", Name = "Western Wizards", City = "Western", Nick = "Wizards", Primary = "#FFEA00", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 6946514289, Pants = 6946517385 }, Away = { Shirt = 3226559960, Pants = 3226680742 }, Owners = {} },
	{ Code = "ARC", Name = "Arctic Avalanche", City = "Arctic", Nick = "Avalanche", Primary = "#7CD6FF", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 6228667567, Pants = 6235271885, Sleeveless = true }, Away = { Shirt = 6947232663, Pants = 6941809786 }, Owners = {} },
	{ Code = "CAR", Name = "Caribbean Commandos", City = "Caribbean", Nick = "Commandos", Primary = "#181818", Secondary = "#D30000", Logo = "",
		Home = { Shirt = 6954151942, Pants = 6954149925 }, Away = { Shirt = 4101968212, Pants = 4101995391 }, Owners = {} },
	{ Code = "MTN", Name = "Mountain Men", City = "Mountain", Nick = "Men", Primary = "#151515", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 3833771684, Pants = 3833789588 }, Away = { Shirt = 3862996779, Pants = 3862978036 }, Owners = {} },
	{ Code = "CEN", Name = "Central Cougars", City = "Central", Nick = "Cougars", Primary = "#B71C1C", Secondary = "#FFD54F", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "BOR", Name = "Boreal Bananas", City = "Boreal", Nick = "Bananas", Primary = "#FDD835", Secondary = "#2E7D32", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "EAS", Name = "Eastern Eagles", City = "Eastern", Nick = "Eagles", Primary = "#0062FF", Secondary = "#FFAA00", Logo = "",
		Home = { Shirt = 3226704705, Pants = 3226692753 }, Away = { Shirt = 3251056581, Pants = 3250241801 }, Owners = {} },
	{ Code = "PAC", Name = "Pacific Pirates", City = "Pacific", Nick = "Pirates", Primary = "#00ACC1", Secondary = "#212121", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "AST", Name = "Atlantic Astros", City = "Atlantic", Nick = "Astros", Primary = "#010038", Secondary = "#FF0037", Logo = "",
		Home = { Shirt = 3356989201, Pants = 3250204184 }, Away = { Shirt = 3356978701, Pants = 3226758548 }, Owners = {} },
	{ Code = "SOU", Name = "Southern Storm", City = "Southern", Nick = "Storm", Primary = "#FF0000", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 3251060883, Pants = 3250204184 }, Away = { Shirt = 6954534427, Pants = 6941757878 }, Owners = {} },
	{ Code = "PLN", Name = "Plain Pain", City = "Plain", Nick = "Pain", Primary = "#9E9E9E", Secondary = "#FF1744", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "LAK", Name = "Lakeside Labradors", City = "Lakeside", Nick = "Labradors", Primary = "#4FC3F7", Secondary = "#FFF59D", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "MED", Name = "Mediterranean", City = "Mediterranean", Nick = "Mediterranean", Primary = "#35728C", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "TAI", Name = "Taiga Thunder", City = "Taiga", Nick = "Thunder", Primary = "#8C3547", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "HER", Name = "Hershey Hunters", City = "Hershey", Nick = "Hunters", Primary = "#6D4C41", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "MIL", Name = "Milwaukee Moose", City = "Milwaukee", Nick = "Moose", Primary = "#508C35", Secondary = "#E9EDF3", Logo = "",
		Home = { Shirt = 5998609378, Pants = 5999026830 }, Away = { Shirt = 5998608954, Pants = 5999026830 }, Owners = {} },
	{ Code = "RCR", Name = "Rapid City Rushers", City = "Rapid City", Nick = "Rushers", Primary = "#3D358C", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "SDS", Name = "San Diego Seals", City = "San Diego", Nick = "Seals", Primary = "#8C3581", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "SEA", Name = "Seattle", City = "Seattle", Nick = "Seattle", Primary = "#478C35", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "TBY", Name = "Tampa Bay", City = "Tampa", Nick = "Bay", Primary = "#65358C", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "DAL", Name = "Dallas Renegades", City = "Dallas", Nick = "Renegades", Primary = "#8C354F", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
}
