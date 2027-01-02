-- lune run test/run.luau <arena source folder> <build output> [only tests whose name has this]
local process = require("@lune/process")
local A = require("./arena")
local M = A.M
local ONLY = process.args[3]
local passed, failed = 0, {}
local clock = os.clock
local function eq(got, want, what) if got ~= want then error(string.format("%s: got %s, wanted %s", what, tostring(got), tostring(want)), 2) end end
local function yes(v, what) if not v then error(what, 2) end end
local function test(name, fn)
	if ONLY and not name:find(ONLY, 1, true) then return end
	M.disk, M.writes, M.down, M.errors = {}, 0, nil, {}
	local from, t0 = #M.servers + 1, clock()
	local ok, err = xpcall(fn, function(e) return tostring(e) .. "\n" .. debug.traceback() end)
	for i = from, #M.servers do
		local sv = M.servers[i]
		if ok and #sv.errors > 0 then ok, err = false, "script error: " .. sv.errors[1] end
		if ok and not sv.opts.expectWarn then
			for _, l in sv.lines do if l:find("^WARN") then ok, err = false, "unexpected warning: " .. l break end end
		end
		sv.dead = true
	end
	print(string.format("%s %s (%.1fs)", ok and "ok  " or "FAIL", name, clock() - t0))
	if ok then passed += 1 else table.insert(failed, name) print(err) end
end
local function rec(code) return M.raw.decode(M.disk["FBL_GameSaves_v1/m_" .. code]) end
local function newest(code) local r = rec(code) return r.list[#r.list] end
local function saveKey(code, e) return "FBL_GameSaves_v1/s_" .. code .. "_" .. (e.k or (e.e .. "_" .. e.n)) end
local function code(sv) return sv.D.saves.code() end
local function score(sv) return sv.sb.HomeScore.Value .. "-" .. sv.sb.AwayScore.Value end
local function restore(sv, c, spec, who) sv.say(who or sv.ref, "/restore FBL-" .. c .. (spec and (" " .. spec) or "")) M.run(6) end
local function resumePlay(sv) sv.say(sv.ref, "/resume") A.to(sv, "Live", 60) M.run(0.3) end
local function fresh(id, skip) local sv = A.server({jobId = id}) A.ref(sv) A.people(sv, skip) return sv end
local function finishGame(sv) -- an official ends nothing by hand: the last half just runs out, 7+ apart so there's no Last Attack
	M.as(sv, function() sv.D.period = 2 sv.D.remaining = 3 end)
	A.to(sv, "PostGame", 60)
	M.run(8)
end
local function play2(sv) -- a bit of a game: 3-1, a timeout, some stats
	A.goal(sv, "HomeTip", 3) A.to(sv, "Live") M.run(15)
	A.goal(sv, "AwayLeft", 1) A.to(sv, "Live") M.run(15)
	A.hold(sv, "HomeTip") M.run(0.5)
	sv.say(sv.p.HomeTip, "timeout")
	A.to(sv, "Timeout", 5) A.to(sv, "Live") M.run(25)
end

test("a crash is restored in a new server with everything back", function()
	local a = A.game({jobId = "aaaa-1"})
	play2(a)
	local c, left = code(a), a.D.remaining
	local stats = M.raw.encode({a.row("HomeTip").Points.Value, a.row("AwayLeft").Points.Value})
	a.crash()
	M.run(120)
	local b = fresh("bbbb-2")
	restore(b, c)
	eq(b.D.state, "GameRestored", "state")
	eq(score(b), "3-1", "score")
	yes(b.D.remaining >= left and b.D.remaining - left <= 11, "at most 10 s lost, lost " .. (b.D.remaining - left))
	eq(b.setup:GetAttribute("HomeTeam"), "Philadelphia", "home team")
	eq(b.setup:GetAttribute("HomeKit"), 2, "home kit")
	eq(b.sb.AwayTeam.Value, "Northern", "scoreboard team")
	eq(b.folder:GetAttribute("HomeName"), "Philadelphia Phantoms", "name")
	for n, x in {HomeTip = "Home", HomeBench = "Home", AwayGK = "Away"} do eq(b.p[n].Team.Name, x, n .. " team") end
	eq(M.raw.encode({b.row("HomeTip").Points.Value, b.row("AwayLeft").Points.Value}), stats, "stats")
	eq(b.setup:GetAttribute("HomeManager"), 105, "home manager") eq(b.setup:GetAttribute("AwayManager"), 205, "away manager")
	yes(b.clip:GetAttribute("HomeLineupFull") and b.clip:GetAttribute("AwayLineupFull"), "lineups full")
	local clock = b.D.remaining
	M.run(30)
	eq(b.D.remaining, clock, "the clock waits")
	resumePlay(b)
	eq(b.BM.tips, 1, "tip-off")
	eq(b.TM.getKeeper("Home"), b.p.HomeGK, "home keeper") eq(b.TM.getKeeper("Away"), b.p.AwayGK, "away keeper")
	eq(b.D.leagueTip.Home, b.p.HomeTip, "tip taker")
	yes(b.p.HomeBench:GetAttribute("LeagueBench") == true, "the bench player is on the bench")
	yes(not b.p.HomeLeft:GetAttribute("LeagueBench"), "a starter is not")
	A.hold(b, "HomeTip") M.run(0.5)
	b.say(b.p.HomeTip, "timeout") A.to(b, "Timeout", 5)
	eq(b.folder:GetAttribute("HomeTimeouts") or 1, 1, "timeouts left") -- 3, one before the crash, one now
	A.to(b, "Live") M.run(15)
	A.goal(b, "HomeTip", 1) A.to(b, "Live") M.run(2)
	eq(b.row("HomeTip").Points.Value, 4, "points go on")
	eq(newest(c).h, 4, "and it keeps saving under the same code") eq(code(b), c, "code")
	eq(#b.posts, 1, "one Discord log") eq(b.posts[1].body.by.name, "RefOne", "who") eq(b.posts[1].body.homeScore, 3, "logged score")
end)

test("after a restore the result counts exactly once", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local c = code(a)
	a.crash()
	local b = fresh("bbbb-2")
	M.run(60)
	restore(b, c) resumePlay(b)
	finishGame(b)
	eq(#b.results, 1, "results") eq(#b.stats, 1, "stats saves") eq(#a.results, 0, "old server")
	eq(b.results[1].home.score, 9, "score")
	local seen = 0
	for _, p in b.results[1].players do if p.name == "HomeTip" then seen += 1 eq(p.pts, 9, "points") end end
	eq(seen, 1, "listed once")
	eq(rec(c).status, "finished", "status")
	A.to(b, "WaitingForPlayers", 60)
	restore(b, c)
	yes(b.heard(b.ref, "already finished 9-0"), "a finished game is refused: " .. b.last(b.ref))
	eq(b.D.state, "WaitingForPlayers", "nothing changed")
end)

test("a server that is still running stops when its game moves", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local c = code(a)
	local b = fresh("bbbb-2")
	restore(b, c)
	yes(b.last(b.ref):find("still being played in another server", 1, true), "asks first: " .. b.last(b.ref))
	eq(a.D.state, "Live", "nothing happened yet")
	restore(b, c)
	eq(b.D.state, "GameRestored", "moved")
	M.run(15)
	eq(a.D.state, "WaitingForPlayers", "the old one stopped")
	eq(a.TM.count("Home"), 0, "its teams are cleared")
	eq(rec(c).owner, "bbbb-2", "owner")
	M.run(30) eq(#a.results, 0, "no result from it")
	resumePlay(b) finishGame(b)
	eq(#b.results, 1, "one result")
end)

test("the old server reaches the end before noticing: still one result", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local c = code(a)
	local b = fresh("bbbb-2")
	-- its data stores are down, so it can't notice; then they're back right as the game ends
	a.opts.expectWarn = true
	M.down = function(_, _, sv) return sv == a and "error" or nil end
	M.run(50)
	restore(b, c) if b.D.state ~= "GameRestored" then restore(b, c) end
	eq(b.D.state, "GameRestored", "restored")
	M.as(a, function() a.D.period = 2 a.D.remaining = 1 end)
	A.to(a, "PostGame", 30)
	M.run(3)
	M.down = nil
	M.run(20)
	eq(#a.results, 0, "results from the old one") eq(#a.stats, 0, "stats from the old one")
	yes(a.heard(a.ref, "This result was not sent"), "the officials there are told")
	A.to(a, "WaitingForPlayers", 90)
	resumePlay(b) finishGame(b) eq(#b.results, 1, "one result")
end)

test("the result that lands first wins: a restore at the last moment is refused", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local c = code(a)
	local b = fresh("bbbb-2")
	restore(b, c)
	M.as(a, function() a.D.period = 2 a.D.remaining = 0.05 end)
	M.run(0.1)
	b.say(b.ref, "/restore FBL-" .. c)
	M.run(15)
	eq(#a.results + (b.D.state == "GameRestored" and 1 or 0), 1, "exactly one of them has the game")
end)

test("a restore right as the game ends here can't send a result twice", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local c = code(a)
	M.as(a, function() a.D.period = 2 a.D.remaining = 1 end)
	A.to(a, "PostGame", 30)
	restore(a, c) restore(a, c)
	yes(a.heard(a.ref, "just ended"), "refused: " .. a.last(a.ref))
	A.to(a, "WaitingForPlayers", 90)
	eq(#a.results, 1, "one result") eq(#a.stats, 1, "one stats save") eq(rec(c).status, "finished", "finished")
end)

test("a restore already running when the game ends: still one result, for every moment it can land", function()
	for i = 0, 12 do
		local a = A.game({jobId = "aaaa-" .. i})
		for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
		local c = code(a)
		a.say(a.ref, "/restore FBL-" .. c) M.run(2) -- (asks first)
		M.as(a, function() a.D.period = 2 a.D.remaining = 0.05 + i * 0.1 end)
		a.say(a.ref, "/restore FBL-" .. c .. " ") a.say(a.ref, "/restore FBL-" .. c)
		M.run(25)
		if a.D.state == "GameRestored" then
			eq(#a.results, 0, "not sent before it's played, " .. i) eq(#a.stats, 0, "nor the stats, " .. i)
			resumePlay(a) finishGame(a)
		end
		eq(#a.results, 1, "one result, " .. i) eq(#a.stats, 1, "one stats save, " .. i)
		a.dead = true
	end
end)

test("both sends at the end of a game get the same answer, whatever happens in between", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local other = code(a) a.crash() M.run(60)
	local b = A.game({jobId = "bbbb-2"})
	for _ = 1, 3 do A.goal(b, "HomeTip", 3) A.to(b, "Live") M.run(12) end
	local c = code(b)
	local d = fresh("dddd-3")
	b.opts.expectWarn = true
	M.down = function(_, _, sv) return sv == b and "error" or nil end -- it can't notice that its game moved
	M.run(50) restore(d, c) if d.D.state ~= "GameRestored" then restore(d, c) end
	M.as(b, function() b.D.period = 2 b.D.remaining = 1 end) A.to(b, "PostGame", 30) M.run(2)
	M.down = nil
	A.to(b, "WaitingForPlayers", 120)
	eq(#b.results + #b.stats, 0, "nothing sent from here")
	restore(b, other) -- a different game takes over here
	eq(b.D.state, "GameRestored", "restored: " .. b.last(b.ref))
	local late
	M.as(b, function() late = b.D.saves.finish() end) M.run(2)
	eq(late, false, "a late second call gets the first one's answer")
	eq(rec(other).status, "live", "and the other game wasn't marked finished")
end)

test("an exploiter spoils the score: an older save brings the real game back", function()
	local a = A.game({jobId = "aaaa-1"})
	play2(a)
	local c = code(a)
	local good = a.D.remaining
	M.as(a, function() a.sb.HomeScore.Value = 99 a.row("HomeTip").Points.Value = 500 end)
	M.run(35)
	eq(newest(c).h, 99, "the spoiled score was saved too")
	local at = 600 - good - 1 -- (a second before it went wrong)
	local spec = string.format("%d:%02d", at // 60, math.floor(at % 60))
	restore(a, c, spec)
	yes(a.last(a.ref):find("Type it again", 1, true), "asks first: " .. a.last(a.ref)) eq(a.D.state, "Live", "still live")
	restore(a, c, spec)
	eq(a.D.state, "GameRestored", "restored here")
	eq(score(a), "3-1", "score") eq(a.row("HomeTip").Points.Value, 3, "points")
	yes(a.D.remaining >= good, "clock went back")
	eq(a.TM.count("Home"), 5, "everyone is still on their team") eq(a.TM.getKeeper("Home"), a.p.HomeGK, "keeper")
	yes(a.clip:GetAttribute("HomeLineupFull"), "lineup kept")
	-- a crash right now must bring back the good one, not the spoiled one
	a.crash() M.run(60)
	local b = fresh("bbbb-2")
	restore(b, c)
	eq(score(b), "3-1", "after another crash")
	b.say(b.ref, "/saves " .. c) M.run(3)
	yes(b.heard(b.ref, "99-1"), "the spoiled save is still listed (nothing is thrown away)")
	yes(b.heard(b.ref, "just before a restore"), "and the undo save")
	resumePlay(b) eq(score(b), "3-1", "plays on")
end)

test("an exact save number can be picked, and a wrong one is refused", function()
	local a = A.game({jobId = "aaaa-1"})
	local c = code(a)
	local first = rec(c).list[1]
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	a.crash() M.run(60)
	local b = fresh("bbbb-2")
	restore(b, c, "#999") yes(b.last(b.ref):find("no save #999", 1, true), b.last(b.ref))
	restore(b, c, "banana") yes(b.last(b.ref):find("Type it like", 1, true), b.last(b.ref))
	restore(b, "QQQQ") yes(b.last(b.ref):find("no saved game", 1, true), b.last(b.ref))
	restore(b, "nope-no") yes(b.last(b.ref):find("Codes look like", 1, true), b.last(b.ref))
	eq(b.D.state, "WaitingForPlayers", "nothing happened")
	restore(b, c, "#" .. first.n)
	eq(b.D.state, "GameRestored", "state") eq(score(b), "0-0", "score")
end)

test("typing it again restores the save the first message named, even if newer ones came in", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a)
	local named = newest(c)
	a.say(a.ref, "/restore FBL-" .. c) M.run(2)
	A.goal(a, "HomeTip", 1) M.run(3)
	yes(newest(c).n > named.n and newest(c).h == 4, "a newer save came in")
	restore(a, c)
	eq(a.D.state, "GameRestored", "restored: " .. a.last(a.ref)) eq(score(a), "3-0", "score")
	eq(newest(c).k, named.e .. "_" .. named.n, "the named save")
	resumePlay(a) a.say(a.ref, "/restore FBL-" .. c) M.run(25) -- too late to count as typed again
	local n = #a.said.RefOne restore(a, c) yes(a.last(a.ref):find("Type it again", 1, true) and #a.said.RefOne > n, "asks again") eq(a.D.state, "Live", "still live")
end)

test("timeouts and violations come back with the values they had", function()
	local a = A.game({jobId = "aaaa-1"})
	A.hold(a, "HomeTip") M.run(0.5) a.say(a.p.HomeTip, "timeout") A.to(a, "Timeout", 5) A.to(a, "Live") M.run(2)
	for _ = 1, 2 do
		M.as(a, function() a.D.pending = {kind = "traveling", team = "Away", player = a.p.AwayTip, offense = "Home"} end)
		A.to(a, "DeadBall", 5) A.to(a, "Live") M.run(2)
	end
	M.run(12)
	local c = code(a)
	local d = M.raw.decode(M.disk[saveKey(c, newest(c))])
	eq(d.home.timeouts, 2, "saved home timeouts") eq(d.away.timeouts, 3, "saved away timeouts") eq(d.away.violations, 2, "saved violations") eq(d.home.violations, 0, "home violations")
	a.crash() M.run(60)
	local b = fresh("bbbb-2") restore(b, c) resumePlay(b)
	for _ = 1, 3 do A.goal(b, "HomeTip", 3) A.to(b, "Live") M.run(12) end
	finishGame(b)
	local r = b.results[1]
	eq(r.home.timeouts, 1, "home timeouts used") eq(r.away.timeouts, 0, "away") eq(r.away.vio, 2, "away violations") eq(r.home.vio, 0, "home violations")
end)

test("only officials can use it", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a)
	for _, n in {"HomeBench", "AwayTip"} do -- a manager and a player
		a.say(a.p[n], "/restore FBL-" .. c) M.run(1) a.say(a.p[n], "/restore FBL-" .. c .. " ") M.run(4)
		yes(a.last(a.p[n]):find("Only officials", 1, true), "told no") eq(a.D.state, "Live", "still live")
	end
	a.say(a.p.AwayTip, "/saves") M.run(1) eq(#a.said.AwayTip, 3, "no list either")
	restore(a, c) restore(a, c) eq(a.D.state, "GameRestored", "the ref can")
	a.say(a.p.AwayTip, "/resume") M.run(15) eq(a.D.state, "GameRestored", "a player can't resume")
	a.say(a.p.AwayTip, "/cancelrestore") M.run(2) eq(a.D.state, "GameRestored", "or cancel")
end)

test("an official who also plays can restore, go back to their team, and resume from there", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a) a.crash() M.run(60)
	local b = A.server({jobId = "bbbb-2"}) A.people(b)
	local boss = b.p.HomeBench -- the home manager
	local teams = b.service("Teams")
	M.as(b, function() boss.Team = teams.Refs end) M.run(1)
	restore(b, c, nil, boss) eq(b.D.state, "GameRestored", b.last(boss)) eq(boss.Team.Name, "Refs", "left on Refs")
	M.as(b, function() b.TM.draftTo(b.p.HomeBench, "Home", "test") end) M.run(1)
	if boss.Team.Name ~= "Home" then M.as(b, function() boss.Team = teams.Home end) M.run(1) end
	eq(b.setup:GetAttribute("HomeManager"), 105, "manager again")
	b.say(b.p.AwayTip, "/resume") M.run(1) yes(b.last(b.p.AwayTip):find("Only officials", 1, true), "nobody else can")
	b.say(boss, "/restore " .. c) M.run(1) yes(b.last(boss):find("Only officials", 1, true), "and restoring needs Refs")
	b.say(boss, "/resume") A.to(b, "Live", 60)
	eq(b.setup:GetAttribute("HomeManager"), 105, "still manager") eq(b.row("HomeTip").Points.Value, 3, "stats")
	b.say(boss, "/cancelrestore") M.run(1) yes(b.last(boss):find("Only officials", 1, true), "not once it's playing")
end)

test("a playing manager goes to Refs to rewind their own running game, twice, and gets their job and box back", function()
	local a = A.game({jobId = "aaaa-1"})
	local boss, teams = a.p.HomeLeft, a.service("Teams")
	yes(a.ask(a.setup, a.ref, "setManager", "Home", 102).ok, "HomeLeft plays and manages")
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a)
	local good = newest(c).n
	M.as(a, function() a.sb.HomeScore.Value = 99 end) M.run(12)
	local function rewind()
		M.as(a, function() boss.Team = teams.Refs end) M.run(1)
		eq(a.setup:GetAttribute("HomeManager"), 0, "the job empties on Refs")
		restore(a, c, "#" .. good, boss) if score(a) ~= "3-0" or a.D.state ~= "GameRestored" then restore(a, c, "#" .. good, boss) end
		eq(a.D.state, "GameRestored", a.last(boss)) eq(score(a), "3-0", "score")
		M.run(3)
		M.as(a, function() boss.Team = teams.Home end) M.run(2)
		eq(a.setup:GetAttribute("HomeManager"), 102, "manager again") eq(boss:GetAttribute("LeagueManager"), "Home", "shown as manager")
	end
	rewind()
	M.as(a, function() a.sb.HomeScore.Value = 50 end)
	rewind() -- picks again while it waits
	a.say(boss, "/resume") A.to(a, "Live", 60) M.run(1)
	eq(a.D.leagueLineup.Home.left, 102, "their box") eq(a.D.leagueLineup.Home.tip, 101, "the others keep theirs")
	eq(a.setup:GetAttribute("AwayManager"), 205, "the other manager") eq(a.TM.getKeeper("Home"), a.p.HomeGK, "keeper")
	yes(boss:GetAttribute("LeagueBench") ~= true and a.p.HomeBench:GetAttribute("LeagueBench") == true, "on the field, and the sub is back on the bench")
end)

test("players who come back late get their team, box and stats", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a)
	a.crash() M.run(60)
	local b = fresh("bbbb-2", {HomeTip = true, AwayGK = true, AwayBench = true})
	restore(b, c)
	eq(b.p.HomeTip, nil, "not here yet") eq(b.TM.count("Home"), 4, "home")
	yes(not b.clip:GetAttribute("AwayLineupFull"), "a box is waiting")
	A.people(b) M.run(4)
	eq(b.p.HomeTip.Team.Name, "Home", "back on Home") eq(b.p.AwayGK.Team.Name, "Away", "back on Away")
	eq(b.setup:GetAttribute("AwayManager"), 205, "manager back")
	yes(b.clip:GetAttribute("HomeLineupFull") and b.clip:GetAttribute("AwayLineupFull"), "boxes filled")
	eq(b.row("HomeTip").Points.Value, 3, "points kept")
	resumePlay(b)
	eq(b.TM.getKeeper("Away"), b.p.AwayGK, "keeper") eq(b.D.leagueTip.Home, b.p.HomeTip, "tip taker")
end)

test("someone who never comes back keeps their stats in the result", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local c = code(a)
	a.crash() M.run(60)
	local b = fresh("bbbb-2", {HomeTip = true})
	restore(b, c) resumePlay(b) finishGame(b)
	eq(#b.results, 1, "one result")
	local n = 0
	for _, p in b.results[1].players do if p.name == "HomeTip" then n += 1 eq(p.pts, 9, "points") eq(p.side, "Home", "side") end end
	eq(n, 1, "listed once")
end)

test("a save in the middle of halftime comes back as the start of the 2nd half", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 1) A.to(a, "Live") M.run(5)
	M.as(a, function() a.D.remaining = 0.5 end) A.hold(a, "HomeTip") M.run(2)
	A.hold(a, "AwayLeft")
	A.to(a, "Halftime", 20) M.run(15)
	local c = code(a) a.crash() M.run(60)
	local b = fresh("bbbb-2") restore(b, c)
	eq(b.D.period, 2, "half") eq(b.D.remaining, 600, "clock") eq(score(b), "1-0", "score")
	resumePlay(b) eq(b.D.period, 2, "2nd half") yes(b.D.remaining > 595, "full half left")
end)

test("a Last Attack and overtime come back as they were", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(5)
	M.as(a, function() a.D.period = 2 a.folder.Period.Value = 2 a.D.remaining = 0.5 end) A.hold(a, "AwayLeft")
	M.run(14)
	eq(a.D.la and a.D.la.mode, "attack", "last attack") eq(a.D.la.team, "Away", "by Away")
	local c, rem = code(a), a.D.remaining
	yes(rem < 0, "past 20:00")
	a.crash() M.run(60)
	local b = fresh("bbbb-2") restore(b, c)
	eq(b.D.la and b.D.la.mode, "attack", "still a last attack") eq(b.folder:GetAttribute("LastAttack"), "Away", "shown") yes(b.D.remaining <= 0, "past 20:00")
	resumePlay(b)
	eq(b.OF.placed, "Away", "Away's keeper has the ball") eq(b.D.period, 2, "2nd half") yes(b.D.la ~= nil, "not ended by the restart")
	eq(b.folder:GetAttribute("HomeTimeouts"), a.folder:GetAttribute("HomeTimeouts"), "no timeout used up")
	A.goal(b, "AwayLeft", 3) A.to(b, "Live") M.run(12)
	eq(b.D.la.mode, "ot", "tied: overtime")
	b.crash() M.run(60)
	local d = fresh("dddd-3") restore(d, c)
	eq(d.D.la.mode, "ot", "overtime") eq(d.folder:GetAttribute("Overtime"), true, "shown") eq(score(d), "3-3", "score")
	resumePlay(d)
	A.goal(d, "HomeTip", 1) A.to(d, "Live") M.run(2) eq(d.D.la.mode, "otmust", "Away must score")
	A.hold(d, "AwayTip") M.run(1) A.hold(d, "HomeTip")
	A.to(d, "PostGame", 30) M.run(10)
	eq(#d.results, 1, "one result") eq(d.results[1].overtime, true, "marked overtime") eq(d.results[1].home.score, 4, "score")
end)

test("a damaged newest save falls back to the one before", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(25)
	local c = code(a) a.crash() M.run(60)
	local list = rec(c).list
	local bad = {'{"v":1}', '"junk"', '{"v":1,"pd":1,"rem":"x"}'}
	for i, s in bad do M.disk[saveKey(c, list[#list + 1 - i])] = s end
	local b = fresh("bbbb-2") restore(b, c)
	eq(b.D.state, "GameRestored", "state: " .. b.last(b.ref))
	eq(rec(c).list[#rec(c).list].k, "1_" .. list[#list - 3].n, "the newest good one")
	local d = fresh("dddd-3")
	M.run(60)
	local broken = list[#list].n
	restore(d, c, "#" .. broken) restore(d, c, "#" .. broken)
	yes(d.heard(d.ref, "damaged"), "an exact damaged one is refused: " .. d.last(d.ref)) eq(d.D.state, "WaitingForPlayers", "nothing changed")
end)

test("data stores go down: the game goes on, officials are told, and it catches up", function()
	local a = A.server({jobId = "aaaa-1", expectWarn = true}) A.ref(a) A.people(a) A.setup(a) A.start(a)
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c, n = code(a), newest(code(a)).n
	M.down = function() return "error" end
	M.run(60)
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(20)
	eq(score(a), "6-0", "the game goes on") yes(a.heard(a.ref, "aren't working right now"), "told")
	eq(newest(c).n, n, "nothing saved")
	M.down = nil M.run(20)
	eq(newest(c).h, 6, "caught up") yes(a.heard(a.ref, "working again"), "told again")
	-- answers that never arrive must not break the list
	local k = 0
	M.down = function(m) k += 1 return (m ~= "GetAsync" and k % 2 == 0) and "lost" or nil end
	M.run(60) M.down = nil M.run(15)
	local last = 0
	for _, e in rec(c).list do yes(e.n > last, "numbers only go up") last = e.n yes(M.disk[saveKey(c, e)], "every listed save exists: " .. e.n) end
	a.crash() M.run(50)
	local b = fresh("bbbb-2")
	M.down = function() return "error" end
	restore(b, c) M.run(10) yes(b.last(b.ref):find("Can't reach the saves", 1, true), b.last(b.ref)) eq(b.D.state, "WaitingForPlayers", "nothing changed")
	M.down = nil
	restore(b, c) eq(score(b), "6-0", "then it works")
end)

test("data stores down when the game ends: the result still goes out once", function()
	local a = A.server({jobId = "aaaa-1", expectWarn = true}) A.ref(a) A.people(a) A.setup(a) A.start(a)
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	M.down = function() return "error" end
	finishGame(a) eq(#a.results, 0, "waits")
	M.run(400)
	eq(#a.results, 1, "sent") eq(#a.stats, 1, "stats") eq(a.results[1].home.score, 9, "right score")
end)

test("an official takes over while the restored game waits, and hands back", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a) a.crash() M.run(50)
	local b = fresh("bbbb-2") restore(b, c)
	M.as(b, function() b.D.requestRefControl(b.ref, "test") end)
	A.to(b, "RefControl", 5) M.run(5)
	eq(score(b), "3-0", "score")
	M.as(b, function() b.D.handBack() end)
	A.to(b, "GameRestored", 30)
	eq(b.D.period, 1, "the match is still on")
	resumePlay(b) eq(score(b), "3-0", "score") M.run(12) eq(newest(c).e, 2, "and it's being saved")
end)

test("the server crashes again while the restored game waits", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a) a.crash() M.run(50)
	local b = fresh("bbbb-2") restore(b, c) M.run(20) b.crash() M.run(60)
	local d = fresh("dddd-3") restore(d, c) eq(d.D.state, "GameRestored", d.last(d.ref)) eq(score(d), "3-0", "score")
	resumePlay(d)
end)

test("cancelling puts it away, and it can be restored again", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a) a.crash() M.run(50)
	local b = fresh("bbbb-2") restore(b, c)
	b.say(b.ref, "/cancelrestore") A.to(b, "WaitingForPlayers", 10) M.run(3)
	eq(b.TM.count("Home"), 0, "teams cleared") eq(b.D.period, 0, "no match") eq(code(b), nil, "not saving")
	restore(b, c) eq(b.D.state, "GameRestored", "again") eq(score(b), "3-0", "score") eq(b.TM.count("Home"), 5, "teams back")
	resumePlay(b)
end)

test("a new game after a restored one starts clean with its own code", function()
	local a = A.game({jobId = "aaaa-1"})
	for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
	local c = code(a) a.crash() M.run(50)
	local b = fresh("bbbb-2") restore(b, c) resumePlay(b) finishGame(b) A.to(b, "WaitingForPlayers", 90) M.run(3)
	eq(code(b), nil, "no game")
	A.setup(b) A.start(b)
	yes(code(b) and code(b) ~= c, "a new code") eq(score(b), "0-0", "score") eq(b.row("HomeTip").Points.Value, 0, "stats")
end)

test("another game being played here is replaced, and can be brought back too", function()
	local a = A.game({jobId = "aaaa-1"})
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a) a.crash() M.run(50)
	local b = A.game({jobId = "bbbb-2"})
	A.goal(b, "AwayTip", 1) A.to(b, "Live") M.run(12)
	local c2 = code(b)
	restore(b, c) eq(b.D.state, "Live", "asks first") restore(b, c)
	eq(score(b), "3-0", "the old game") resumePlay(b) eq(code(b), c, "its code")
	restore(b, c2) restore(b, c2)
	eq(b.D.state, "GameRestored", b.last(b.ref)) eq(score(b), "0-1", "the other one again") eq(b.row("HomeTip").Points.Value, 0, "its stats")
	resumePlay(b)
end)

test("a server that shuts down normally saves right at the end", function()
	local a = A.game({jobId = "aaaa-1"})
	M.run(7)
	local c, left = code(a), nil
	A.hold(a, "HomeTip") M.run(6)
	left = a.D.remaining a.close()
	eq(newest(c).why, "closing", "a last save")
	local b = fresh("bbbb-2") restore(b, c) restore(b, c)
	yes(math.abs(b.D.remaining - left) < 1, "nothing lost")
end)

test("a shutdown that removes the players first keeps the managers and lineups", function()
	for _, gap in {0, 0.4} do -- everyone at once, or one after another (the clipboard starts filling boxes from the bench)
		M.disk = {}
		local a = A.game({jobId = "aaaa-1"})
		A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(9)
		local c = code(a)
		for _, side in {"Home", "Away"} do for _, x in A.PEOPLE[side] do a.leave(a.p[x[1]]) if gap > 0 then M.run(gap) end end end
		a.leave(a.ref)
		a.close()
		local d = M.raw.decode(M.disk[saveKey(c, newest(c))])
		eq(newest(c).why, "closing", "a last save") eq(d.home.manager, 105, "manager " .. gap) eq(d.home.keeper, 104, "keeper " .. gap)
		M.run(60)
		local b = fresh("bbbb-2") restore(b, c)
		eq(b.setup:GetAttribute("HomeManager"), 105, "home manager") eq(b.setup:GetAttribute("AwayManager"), 205, "away manager")
		yes(b.clip:GetAttribute("HomeLineupFull") and b.clip:GetAttribute("AwayLineupFull"), "lineups full")
		resumePlay(b)
		eq(b.TM.getKeeper("Away"), b.p.AwayGK, "keeper") eq(b.D.leagueTip.Home, b.p.HomeTip, "tip taker")
		eq(b.p.HomeBench.Team.Name, "Home", "bench") eq(b.row("HomeTip").Points.Value, 3, "stats")
		b.dead = true
	end
end)

test("someone who left long before the shutdown isn't put back in a box", function()
	local a = A.game({jobId = "aaaa-1"})
	a.leave(a.p.HomeLeft) a.p.HomeLeft = nil
	M.run(60)
	a.close()
	local c for k in M.disk do c = c or k:match("/m_(%w+)$") end
	local d = M.raw.decode(M.disk[saveKey(c, newest(c))])
	eq(d.home.lineup.left, 0, "the box stays empty until a dead ball brings the sub on") eq(d.home.lineup.tip, 101, "the others stay")
end)

test("the two-person try works as written in the plan", function()
	local a = A.server({jobId = "aaaa-1", small = true, placeId = 77})
	local p1, p2 = a.join("Official", 301, "Fans"), a.join("Friend", 302, "Fans")
	M.run(1)
	yes(a.ask(a.setup, p1, "move", 301, "Home").ok and a.ask(a.setup, p1, "move", 302, "Away").ok, "teams")
	yes(a.ask(a.setup, p1, "setTeams", {Home = {key = "Philadelphia", kit = 1}, Away = {key = "Northern", kit = 1}}).ok, "kits")
	yes(a.ask(a.setup, p1, "startGame").ok, "start") A.to(a, "Live") M.run(2)
	a.p = {Friend = p2, Official = p1}
	a.say(p2, "/saves") M.run(1) yes(a.last(p2):find("Only officials", 1, true), "the friend is refused")
	A.goal(a, "Friend", 1) A.to(a, "Live") M.run(12)
	local c for k in M.disk do c = c or k:match("/m_(%w+)$") end
	a.leave(p1) a.leave(p2) a.close() M.run(60)
	local b = A.server({jobId = "bbbb-2", small = true, placeId = 77})
	local ref = A.ref(b) M.run(1)
	restore(b, c) eq(b.D.state, "GameRestored", b.last(ref)) eq(score(b), "0-1", "score")
	local f = b.join("Friend", 302, "Fans") M.run(5)
	eq(f.Team.Name, "Away", "back on Away") eq(b.row("Friend").Points.Value, 1, "points")
	b.say(ref, "/resume") M.run(1) b.say(ref, "/resume") A.to(b, "Live", 60)
	M.run(5) eq(b.D.state, "Live", "play goes on")
end)

test("saves thin out but never lose the goals, and the list stays small", function()
	local a = A.game({jobId = "aaaa-1"})
	local c = code(a)
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(480)
	local r, autos, goal = rec(c), 0, false
	for _, e in r.list do if e.why == "auto" then autos += 1 end if e.why == "goal" then goal = true end yes(M.disk[saveKey(c, e)], "exists") end
	yes(autos >= 30 and autos <= 40, "automatic saves kept: " .. autos) yes(goal, "goal kept")
	local files = 0 for k in M.disk do if k:find("/s_" .. c, 1, true) then files += 1 end end
	eq(files, #r.list, "thinned ones are really deleted")
	print("     8 min: " .. M.writes .. " writes, " .. #r.list .. " saves kept, largest " .. M.biggest .. " bytes")
end)

test("without GameSaves the arena plays exactly as before", function()
	for _, o in {{jobId = "aaaa-1", plain = true}, {jobId = "bbbb-2", noSaves = true, expectWarn = true}} do
		local a = A.server(o) A.ref(a) A.people(a) A.setup(a) A.start(a)
		eq(a.D.saves, nil, "off")
		for _ = 1, 3 do A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12) end
		finishGame(a) eq(#a.results, 1, "result") eq(#a.stats, 1, "stats") A.to(a, "WaitingForPlayers", 90)
	end
end)

test("Studio without API access: saves work for that session", function()
	local a = A.server({jobId = "", studio = true, noApi = true, expectWarn = true}) A.ref(a) A.people(a) A.setup(a) A.start(a)
	A.goal(a, "HomeTip", 3) A.to(a, "Live") M.run(12)
	local c = code(a)
	M.as(a, function() a.sb.HomeScore.Value = 50 end) M.run(12)
	a.say(a.p.HomeTip, "/saves " .. c) M.run(2) yes(a.heard(a.p.HomeTip, "50-0"), "anyone can in Studio")
	restore(a, c, "0:10") restore(a, c, "0:10") eq(a.D.state, "GameRestored", a.last(a.ref)) yes(a.sb.HomeScore.Value < 50, "went back")
	resumePlay(a)
end)

print(string.format("%d passed, %d failed", passed, #failed))
if #failed > 0 then process.exit(1) end
