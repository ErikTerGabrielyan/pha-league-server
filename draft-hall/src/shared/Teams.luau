--!strict
-- FBL draft hall: every team. Change a color, logo or jersey here and the big screen, tables and jersey walls follow.
--
--   Logo       Roblox image ID, like "123456789". Empty = a crest with the team's letters in its colors.
--   Home/Away  the image IDs inside the shirt and pants (ShirtTemplate / PantsTemplate), not the catalog item IDs.
--   Cloth      the shirt's own color, for a jersey that hangs or is held up: it shows where the picture has gaps.
--   Owners     Roblox user IDs who can pick for this team when it's on the clock.
--
-- A team only takes part in the draft if its Code is in Config.Draft.Order (or an admin adds it on the panel).

return {
	{ Code = "PHI", Name = "Philadelphia Phantoms", City = "Philadelphia", Nick = "Phantoms", Primary = "#1E1E1E", Secondary = "#FF8C00", Logo = "",
		Home = { Shirt = 6233847417, Cloth = "#F54B03", Pants = 6235192210 }, Away = { Shirt = 6233900884, Cloth = "#F6F6F6", Pants = 6238048230 }, Owners = { 49952478 } }, -- owner: bobe_rt
	{ Code = "NOR", Name = "Northern Nightmares", City = "Northern", Nick = "Nightmares", Primary = "#262626", Secondary = "#59FF00", Logo = "",
		Home = { Shirt = 3226808741, Cloth = "#1E1E1E", Pants = 3226810657 }, Away = { Shirt = 3250149742, Cloth = "#FAFBFA", Pants = 3250156335 }, Owners = { 314982376 } }, -- owner: JT2416
	{ Code = "KYO", Name = "Kyoto Kitsune", City = "Kyoto", Nick = "Kitsune", Primary = "#C80A0F", Secondary = "#F878A8", Logo = "",
		Home = { Shirt = 92023364338641, Cloth = "#FA73A3" }, Away = { Shirt = 138488921870064, Cloth = "#ECD0B7" }, Owners = { 39966962 } }, -- owner: blondedkar
	{ Code = "EDM", Name = "Edmonton Elders", City = "Edmonton", Nick = "Elders", Primary = "#FFAA00", Secondary = "#AA00FF", Logo = "",
		Home = { Shirt = 10161766413, Cloth = "#38589C" }, Away = { Shirt = 10161768189, Cloth = "#FAFAFA" }, Owners = { 343780622 } }, -- owner: zYoIo
	{ Code = "WPG", Name = "Winnipeg Snowpiercers", City = "Winnipeg", Nick = "Snowpiercers", Primary = "#0C3D7D", Secondary = "#00A6FF", Logo = "",
		Home = { Shirt = 5999281035, Pants = 5999274347 }, Away = { Shirt = 5999209420, Cloth = "#FCFCFC", Pants = 5999212518 }, Owners = { 207975668 } }, -- owner: Voccid
	{ Code = "PHX", Name = "Phoenix Prophecy", City = "Phoenix", Nick = "Prophecy", Primary = "#7700FF", Secondary = "#00C4FF", Logo = "",
		Home = { Shirt = 6000005549, Cloth = "#580894", Pants = 6000006293 }, Away = { Shirt = 6000005754, Cloth = "#FDFDFD", Pants = 6000006147 }, Owners = { 387251979 } }, -- owner: funnybear6
	{ Code = "TOR", Name = "Toronto Wizards", City = "Toronto", Nick = "Wizards", Primary = "#55AAFF", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 4335514857, Cloth = "#23BBFD" }, Away = { Shirt = 4333694412, Cloth = "#FDFDFD" }, Owners = { 26400141 } }, -- owner: GoatedErik
	{ Code = "NYK", Name = "New York Knights", City = "New York", Nick = "Knights", Primary = "#2D2D2D", Secondary = "#717171", Logo = "",
		Home = { Shirt = 6755129507, Cloth = "#000000", Pants = 5991131942 }, Away = { Shirt = 6755130057, Cloth = "#F4F5F5", Pants = 5962162843 }, Owners = {} },
	{ Code = "HON", Name = "Honolulu Hydra", City = "Honolulu", Nick = "Hydra", Primary = "#A200BE", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 8787455087, Cloth = "#141414" }, Away = { Shirt = 8787454491, Cloth = "#FAFAFA" }, Owners = {} },
	{ Code = "VAN", Name = "Vancouver Ravens", City = "Vancouver", Nick = "Ravens", Primary = "#FF8C00", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 4331951223, Cloth = "#1B1B1B" }, Away = { Shirt = 4331960837, Cloth = "#FEFEFE" }, Owners = {} },
	{ Code = "DCO", Name = "D.C. Owls", City = "D.C.", Nick = "Owls", Primary = "#000000", Secondary = "#FF870E", Logo = "",
		Home = { Shirt = 6295786045, Cloth = "#222222" }, Away = { Shirt = 6295810721, Cloth = "#E7E7E7" }, Owners = {} },
	{ Code = "MTL", Name = "Montreal Devils", City = "Montreal", Nick = "Devils", Primary = "#AA0000", Secondary = "#000000", Logo = "",
		Home = { Shirt = 4310084590, Cloth = "#620019" }, Away = { Shirt = 4310151521, Cloth = "#121212" }, Owners = {} },
	{ Code = "DET", Name = "Detroit Dynamite", City = "Detroit", Nick = "Dynamite", Primary = "#FF0000", Secondary = "#FFFF00", Logo = "",
		Home = { Shirt = 4335793294, Pants = 4310150489 }, Away = { Shirt = 4341531269, Cloth = "#BA0000", Pants = 4335824758 }, Owners = {} },
	{ Code = "BAL", Name = "Baltimore Blackbirds", City = "Baltimore", Nick = "Blackbirds", Primary = "#2D2D2D", Secondary = "#FFD62F", Logo = "",
		Home = { Shirt = 5997559996, Cloth = "#303030", Pants = 5997560265 }, Away = { Shirt = 5997567161, Cloth = "#FDFDFD", Pants = 5997567424 }, Owners = {} },
	{ Code = "ATL", Name = "Atlanta Apes", City = "Atlanta", Nick = "Apes", Primary = "#7D7D7D", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 6001693951, Cloth = "#646464", Pants = 6001693216 }, Away = { Shirt = 6001694157, Cloth = "#FCFCFC", Pants = 6001693444 }, Owners = {} },
	{ Code = "MIA", Name = "Miami Flamingos", City = "Miami", Nick = "Flamingos", Primary = "#FF00FB", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 4341693158, Pants = 4341690112 }, Away = { Shirt = 4332455377, Cloth = "#FDFDFD", Pants = 4332466223 }, Owners = {} },
	{ Code = "MID", Name = "Midwest Musketeers", City = "Midwest", Nick = "Musketeers", Primary = "#133E00", Secondary = "#FFCEA5", Logo = "",
		Home = { Shirt = 7092906518, Cloth = "#185146" }, Away = { Shirt = 7092903248, Cloth = "#FAFAFA" }, Owners = {} },
	{ Code = "CST", Name = "Coastal Crabs", City = "Coastal", Nick = "Crabs", Primary = "#FFCB8F", Secondary = "#FF0000", Logo = "",
		Home = { Shirt = 6951778792, Cloth = "#C40D2C", Pants = 6951791354 }, Away = { Shirt = 6951779148, Pants = 6951778209 }, Owners = {} },
	{ Code = "WST", Name = "Western Wizards", City = "Western", Nick = "Wizards", Primary = "#FBFF00", Secondary = "#000459", Logo = "",
		Home = { Shirt = 6946514289, Pants = 6946517385 }, Away = { Shirt = 3226559960, Pants = 3226680742 }, Owners = {} },
	{ Code = "ARC", Name = "Arctic Avalanche", City = "Arctic", Nick = "Avalanche", Primary = "#7CD6FF", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 6228667567, Pants = 6235271885, Sleeveless = true }, Away = { Shirt = 6947232663, Pants = 6941809786 }, Owners = {} },
	{ Code = "CAR", Name = "Caribbean Commandos", City = "Caribbean", Nick = "Commandos", Primary = "#181818", Secondary = "#353175", Logo = "",
		Home = { Shirt = 6954151942, Pants = 6954149925 }, Away = { Shirt = 4101968212, Pants = 4101995391 }, Owners = {} },
	{ Code = "MTN", Name = "Mountain Men", City = "Mountain", Nick = "Men", Primary = "#161616", Secondary = "#FFFFFF", Logo = "",
		Home = { Shirt = 3833771684, Cloth = "#202020", Pants = 3833789588 }, Away = { Shirt = 3862996779, Cloth = "#F2F2F2", Pants = 3862978036 }, Owners = {} },
	{ Code = "CEN", Name = "Central Cougars", City = "Central", Nick = "Cougars", Primary = "#FFA201", Secondary = "#C7C7C7", Logo = "",
		Home = { Shirt = 7993564516, Cloth = "#E18508" }, Away = { Shirt = 7993667273, Cloth = "#FAFAFA" }, Owners = {} },
	{ Code = "BOR", Name = "Boreal Bananas", City = "Boreal", Nick = "Bananas", Primary = "#62E3FF", Secondary = "#FFE76E", Logo = "",
		Home = { Shirt = 5828750774, Cloth = "#ACEDFB" }, Away = { Shirt = 5828750774, Cloth = "#ACEDFB" }, Owners = {} },
	{ Code = "EAS", Name = "Eastern Eagles", City = "Eastern", Nick = "Eagles", Primary = "#0066FF", Secondary = "#FFAA00", Logo = "",
		Home = { Shirt = 3226704705, Pants = 3226692753 }, Away = { Shirt = 3251056581, Cloth = "#FBFBFB", Pants = 3250241801 }, Owners = {} },
	{ Code = "PAC", Name = "Pacific Pirates", City = "Pacific", Nick = "Pirates", Primary = "#4A0600", Secondary = "#FFF3F3", Logo = "",
		Home = { Shirt = 7095883891, Cloth = "#D20B39" }, Away = { Shirt = 7092902790, Cloth = "#FAFAFA" }, Owners = {} },
	{ Code = "AST", Name = "Atlantic Astros", City = "Atlantic", Nick = "Astros", Primary = "#00002C", Secondary = "#FF0037", Logo = "",
		Home = { Shirt = 3356989201, Pants = 3250204184 }, Away = { Shirt = 3356978701, Pants = 3226758548 }, Owners = {} },
	{ Code = "SOU", Name = "Southern Storm", City = "Southern", Nick = "Storm", Primary = "#FF1515", Secondary = "#FFF3F3", Logo = "",
		Home = { Shirt = 3251060883, Pants = 3250204184 }, Away = { Shirt = 6954534427, Pants = 6941757878 }, Owners = {} },
	{ Code = "PLN", Name = "Plain Pain", City = "Plain", Nick = "Pain", Primary = "#161616", Secondary = "#FF8ADC", Logo = "",
		Home = { Shirt = 5850095050, Cloth = "#121212" }, Away = { Shirt = 5850095050, Cloth = "#121212" }, Owners = {} },
	{ Code = "LAK", Name = "Lakeside Labradors", City = "Lakeside", Nick = "Labradors", Primary = "#FFDA7B", Secondary = "#23BDFF", Logo = "",
		Home = { Shirt = 7095857183, Cloth = "#E8D3A3" }, Away = { Shirt = 7095847715, Cloth = "#FAFAFA" }, Owners = {} },
	{ Code = "MED", Name = "Mediterranean", City = "Mediterranean", Nick = "Mediterranean", Primary = "#35728C", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "TAI", Name = "Taiga Thunder", City = "Taiga", Nick = "Thunder", Primary = "#75FFEF", Secondary = "#FFEA00", Logo = "",
		Home = { Shirt = 5676306015, Cloth = "#7EDAEE" }, Away = { Shirt = 5676306015, Cloth = "#7EDAEE" }, Owners = {} },
	{ Code = "HER", Name = "Hershey Hunters", City = "Hershey", Nick = "Hunters", Primary = "#6D4C41", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "MIL", Name = "Milwaukee Moose", City = "Milwaukee", Nick = "Moose", Primary = "#955700", Secondary = "#FFA200", Logo = "",
		Home = { Shirt = 5998609378, Cloth = "#573720", Pants = 5999026830 }, Away = { Shirt = 5998608954, Cloth = "#FDFDFD", Pants = 5999026830 }, Owners = {} },
	{ Code = "RCR", Name = "Rapid City Rushers", City = "Rapid City", Nick = "Rushers", Primary = "#3D358C", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "SDS", Name = "San Diego Seals", City = "San Diego", Nick = "Seals", Primary = "#8C3581", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "SEA", Name = "Seattle", City = "Seattle", Nick = "Seattle", Primary = "#478C35", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "TBY", Name = "Tampa Bay", City = "Tampa", Nick = "Bay", Primary = "#65358C", Secondary = "#E9EDF3", Logo = "",
		Home = nil, Away = nil, Owners = {} },
	{ Code = "DAL", Name = "Dallas Renegades", City = "Dallas", Nick = "Renegades", Primary = "#7BBFFF", Secondary = "#FF1D20", Logo = "",
		Home = { Shirt = 6807452463, Cloth = "#141414" }, Away = { Shirt = 6807463169, Cloth = "#C8C9C9" }, Owners = {} },
}
