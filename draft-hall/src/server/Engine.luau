--!strict
-- The rules of the draft: order, clock, picks, skips and undo. No Roblox services in here, so it can be tested alone.
-- Every function that changes something returns true, or false and a sentence that can be shown to the person.

export type Prospect = { id: string, name: string, stars: number? }
export type Slot = { overall: number, round: number, index: number, team: string, skipped: boolean? }
export type Pick = {
	overall: number,
	round: number,
	team: string,
	id: string,
	name: string,
	stars: number?,
	by: string,
	byName: string?, -- who gets the credit on screen
	stat: string?,
	position: string?,
	override: boolean?,
	sync: string?, -- nil (no league server), "waiting", "saved" or "failed"
	syncMessage: string?,
}

local Engine = {}
Engine.__index = Engine

function Engine.new(options: any)
	local self = setmetatable({
		phase = "setup", -- setup | live | paused | done
		rounds = options.Rounds,
		snake = options.Snake,
		secondsPerPick = options.SecondsPerPick,
		whenTimeRunsOut = options.WhenTimeRunsOut,
		cap = options.StarCap,
		enforceCap = options.EnforceCap,
		order = table.clone(options.Order),
		slots = {} :: { Slot },
		picks = {} :: { [number]: Pick },
		current = 1,
		deadline = nil :: number?, -- while live
		remaining = options.SecondsPerPick, -- while not live
		pending = nil :: Pick?, -- made but not revealed yet
		prospects = {} :: { Prospect },
		rosters = {} :: { [string]: { any } },
		removed = {} :: { [string]: boolean }, -- taken off the board by an admin, so league updates don't bring them back
		known = {} :: { [string]: boolean }, -- teams the league server has listed before
		expired = false,
	}, Engine)
	self:_buildSlots()
	return self
end

function Engine:_buildSlots()
	local old = self.slots
	self.slots = {}
	local n = #self.order
	for round = 1, self.rounds do
		for i = 1, n do
			local at = if self.snake and round % 2 == 0 then n - i + 1 else i
			table.insert(self.slots, { overall = #self.slots + 1, round = round, index = i, team = self.order[at] })
		end
	end
	-- Picks already made keep the team that made them.
	for overall, pick in self.picks do
		if self.slots[overall] then
			self.slots[overall].team = pick.team
			self.slots[overall].skipped = old[overall] and old[overall].skipped
		end
	end
end

function Engine:pickCount(): number
	local n = 0
	for _ in self.picks do
		n += 1
	end
	return n
end

function Engine:slot(): Slot?
	return self.slots[self.current]
end

function Engine:_resetClock(now: number)
	self.expired = false
	self.remaining = self.secondsPerPick
	self.deadline = if self.phase == "live" then now + self.secondsPerPick else nil
end

function Engine:timeLeft(now: number): number
	return if self.deadline then math.max(0, self.deadline - now) else self.remaining
end

-- ---------------------------------------------------------------- running it
function Engine:start(now: number): (boolean, string?)
	if self.phase == "live" then
		return false, "The draft is already running."
	end
	if self.phase == "done" then
		return false, "The draft is finished. Undo a pick or reset it to go again."
	end
	if #self.order < 2 then
		return false, "Add at least two teams to the order first."
	end
	self.phase = "live"
	-- With a pick waiting to be revealed the clock stays off; the reveal starts the next one.
	self.deadline = if self.pending then nil else now + self.remaining
	return true
end

function Engine:pause(now: number): (boolean, string?)
	if self.phase ~= "live" then
		return false, "The draft isn't running."
	end
	self.remaining = self:timeLeft(now)
	self.deadline = nil
	self.phase = "paused"
	return true
end

function Engine:setTime(seconds: number, now: number): (boolean, string?)
	seconds = math.clamp(math.floor(seconds), 0, 3600)
	self.expired = false -- also at zero, so tick() still says the time is up
	self.remaining = seconds
	if self.phase == "live" and not self.pending then
		self.deadline = now + seconds
	end
	return true
end

function Engine:setSecondsPerPick(seconds: number, now: number): (boolean, string?)
	self.secondsPerPick = math.clamp(math.floor(seconds), 5, 3600)
	if self.phase == "setup" then
		self:_resetClock(now)
	end
	return true
end

-- Call often. Returns "expired" once when the clock hits zero.
function Engine:tick(now: number): string?
	if self.phase ~= "live" or self.pending or self.expired or not self.deadline then
		return nil
	end
	if now >= self.deadline then
		self.expired = true
		return "expired"
	end
	return nil
end

function Engine:_advance(now: number)
	-- The next open slot after this one, then any earlier slot that was jumped over (but not skipped on purpose).
	local open: number? = nil
	for i = self.current + 1, #self.slots do
		if not self.picks[i] and not self.slots[i].skipped then
			open = i
			break
		end
	end
	if not open then
		for i = 1, #self.slots do
			if not self.picks[i] and not self.slots[i].skipped then
				open = i
				break
			end
		end
	end
	if open then
		self.current = open
		self:_resetClock(now)
	else
		self.phase = "done"
		self.current = #self.slots + 1
		self.deadline = nil
		self.remaining = 0
	end
end

-- ---------------------------------------------------------------- picks
function Engine:capUsed(team: string): number
	local total = 0
	for _, p in self.rosters[team] or {} do
		total += p.stars or 0
	end
	return total
end

function Engine:findProspect(id: string): (Prospect?, number?)
	for i, p in self.prospects do
		if p.id == id then
			return p, i
		end
	end
	return nil
end

function Engine:onTeam(id: string): string?
	for code, list in self.rosters do
		for _, p in list do
			if p.id == id then
				return code
			end
		end
	end
	return nil
end

-- Lock in a pick for the team on the clock. It stays hidden until reveal().
function Engine:submit(prospectId: string, by: string, now: number, override: boolean?): (boolean, string?)
	local slot = self:slot()
	if self.phase ~= "live" or not slot then
		return false, "Start the draft before making a pick."
	end
	if self.pending then
		return false, "A pick is already in. Reveal it or take it back first."
	end
	local prospect = self:findProspect(prospectId)
	if not prospect then
		return false, "That player isn't available."
	end
	local used, stars = self:capUsed(slot.team), prospect.stars or 0
	if self.enforceCap and not override and used + stars > self.cap then
		return false, `{prospect.name} would put {slot.team} at {used + stars} of {self.cap} stars, over the cap.`
	end
	self.remaining = self:timeLeft(now)
	self.deadline = nil
	self.pending = {
		overall = slot.overall,
		round = slot.round,
		team = slot.team,
		id = prospect.id,
		name = prospect.name,
		stars = prospect.stars,
		by = by,
		override = override,
		added = (prospect :: any).added,
		rated = (prospect :: any).rated,
	} :: any
	return true
end

function Engine:takeBackPending(now: number): (boolean, string?)
	if not self.pending then
		return false, "There's no pick waiting."
	end
	self.pending = nil
	if self.phase == "live" then
		self.deadline = now + self.remaining
	end
	return true
end

-- Make the waiting pick official: onto the roster, off the board, next team up.
function Engine:reveal(now: number): Pick?
	local pick = self.pending
	if not pick then
		return nil
	end
	self.pending = nil
	self.picks[pick.overall] = pick
	local _, index = self:findProspect(pick.id)
	if index then
		table.remove(self.prospects, index)
	end
	self.rosters[pick.team] = self.rosters[pick.team] or {}
	table.insert(self.rosters[pick.team], { id = pick.id, name = pick.name, stars = pick.stars, role = "P", drafted = pick.overall })
	self:_advance(now)
	return pick
end

-- Take back a revealed pick (the latest one if no number is given) and put that team back on the clock.
function Engine:undo(overall: number?, now: number): (boolean, string?, Pick?)
	if self.pending then
		return false, "Reveal or take back the waiting pick first."
	end
	if not overall then
		for n in self.picks do
			overall = math.max(overall or 0, n)
		end
	end
	local pick = if overall then self.picks[overall] else nil
	if not pick then
		return false, "There's no pick to undo."
	end
	self.picks[pick.overall] = nil
	local list = self.rosters[pick.team] or {}
	for i = #list, 1, -1 do
		if list[i].id == pick.id then
			table.remove(list, i)
		end
	end
	if not self:findProspect(pick.id) then
		table.insert(self.prospects, { id = pick.id, name = pick.name, stars = pick.stars, added = (pick :: any).added, rated = (pick :: any).rated } :: any)
		self:sortProspects()
	end
	if self.phase == "done" then
		self.phase = "paused"
	end
	self.current = pick.overall
	self:_resetClock(now)
	return true, nil, pick
end

function Engine:skip(now: number): (boolean, string?)
	local slot = self:slot()
	if not slot or self.phase == "setup" or self.phase == "done" then
		return false, "The draft isn't running."
	end
	if self.pending then
		return false, "A pick is already in. Reveal it or take it back first."
	end
	slot.skipped = true
	self:_advance(now)
	return true
end

-- Jump to any open pick, for example one that was skipped.
function Engine:goTo(overall: number, now: number): (boolean, string?)
	if self.pending then
		return false, "Reveal or take back the waiting pick first."
	end
	if not self.slots[overall] then
		return false, `There's no pick {overall}.`
	end
	if self.picks[overall] then
		return false, `Pick {overall} is already made. Undo it first.`
	end
	self.slots[overall].skipped = nil
	self.current = overall
	if self.phase == "done" then
		self.phase = "paused"
	end
	self:_resetClock(now)
	return true
end

-- The best available player who fits under the cap.
function Engine:bestFor(team: string): Prospect?
	local room = self.cap - self:capUsed(team)
	local best: Prospect? = nil
	for _, p in self.prospects do
		if not self.enforceCap or (p.stars or 0) <= room then
			if not best or (p.stars or 0) > (best.stars or 0) then
				best = p
			end
		end
	end
	return best
end

-- ---------------------------------------------------------------- setup
function Engine:_orderLocked(): string?
	return if self.phase ~= "setup" then "The order can only change before the draft starts. Use Trade this pick instead." else nil
end

function Engine:moveTeam(code: string, by: number, now: number): (boolean, string?)
	local locked = self:_orderLocked()
	if locked then
		return false, locked
	end
	local at = table.find(self.order, code)
	if not at then
		return false, "That team isn't in the draft."
	end
	local to = math.clamp(at + by, 1, #self.order)
	table.remove(self.order, at)
	table.insert(self.order, to, code)
	self:_buildSlots()
	self:_resetClock(now)
	return true
end

function Engine:toggleTeam(code: string, now: number): (boolean, string?)
	local locked = self:_orderLocked()
	if locked then
		return false, locked
	end
	local at = table.find(self.order, code)
	if at then
		table.remove(self.order, at)
	else
		table.insert(self.order, code)
	end
	self:_buildSlots()
	self:_resetClock(now)
	return true
end

function Engine:shuffle(random: (number, number) -> number, now: number): (boolean, string?)
	local locked = self:_orderLocked()
	if locked then
		return false, locked
	end
	for i = #self.order, 2, -1 do
		local j = random(1, i)
		self.order[i], self.order[j] = self.order[j], self.order[i]
	end
	self:_buildSlots()
	self:_resetClock(now)
	return true
end

function Engine:setRounds(rounds: number, now: number): (boolean, string?)
	local locked = self:_orderLocked()
	if locked then
		return false, "Rounds can only change before the draft starts."
	end
	self.rounds = math.clamp(math.floor(rounds), 1, 20)
	self:_buildSlots()
	self:_resetClock(now)
	return true
end

function Engine:setSnake(on: boolean, now: number): (boolean, string?)
	local locked = self:_orderLocked()
	if locked then
		return false, "Snake order can only change before the draft starts."
	end
	self.snake = on
	self:_buildSlots()
	self:_resetClock(now)
	return true
end

-- A traded pick: this slot now belongs to another team.
function Engine:tradeSlot(overall: number, team: string): (boolean, string?)
	local slot = self.slots[overall]
	if not slot then
		return false, `There's no pick {overall}.`
	end
	if self.picks[overall] or (self.pending and self.pending.overall == overall) then
		return false, `Pick {overall} is already made.`
	end
	if slot.team == team then
		return false, `Pick {overall} is already theirs.`
	end
	local first = (slot :: any).from or slot.team
	slot.team = team;
	(slot :: any).from = if first ~= team then first else nil -- whose pick it was to begin with
	return true
end

function Engine:sortProspects()
	table.sort(self.prospects, function(a, b)
		local x, y = a.stars or 0, b.stars or 0
		return if x ~= y then x > y else string.lower(a.name) < string.lower(b.name)
	end)
end

function Engine:addProspect(p: Prospect): (boolean, string?)
	if self:findProspect(p.id) then
		return false, `{p.name} is already on the board.`
	end
	self.removed[p.id] = nil
	local team = self:onTeam(p.id)
	if team then
		return false, `{p.name} is already on {team}.`
	end
	table.insert(self.prospects, p)
	self:sortProspects()
	return true
end

function Engine:removeProspect(id: string): (boolean, string?)
	if self.pending and self.pending.id == id then
		return false, "That player's pick is already in."
	end
	local _, index = self:findProspect(id)
	if not index then
		return false, "That player isn't on the board."
	end
	table.remove(self.prospects, index)
	self.removed[id] = true
	return true
end

function Engine:setStars(id: string, stars: number?): (boolean, string?)
	local p = self:findProspect(id)
	if not p then
		return false, "That player isn't on the board."
	end
	p.stars = if stars then math.clamp(math.round(stars * 2) / 2, 0.5, 5) else nil
	(p :: any).rated = true -- set here, so it wins over the league's rating
	self:sortProspects()
	return true
end

-- The league's active teams. Folded ones leave the order and new ones join the end; teams an admin took out stay out.
-- Once the draft has started the order is left alone. Returns true if anything changed.
function Engine:setTeams(codes: { string }, now: number): boolean
	if #codes == 0 or self.phase ~= "setup" then
		return false
	end
	local changed = false
	for i = #self.order, 1, -1 do
		if not table.find(codes, self.order[i]) then
			table.remove(self.order, i)
			changed = true
		end
	end
	for _, code in codes do
		if not self.known[code] and not table.find(self.order, code) then
			table.insert(self.order, code)
			changed = true
		end
		self.known[code] = true
	end
	if changed then
		self:_buildSlots()
		self:_resetClock(now)
	end
	return changed
end

-- Put the first round in this order. Teams it doesn't mention keep their places after the rest.
function Engine:setOrder(codes: { string }, now: number): (boolean, string?)
	local locked = self:_orderLocked()
	if locked then
		return false, locked
	end
	local order = {}
	for _, list in { codes, self.order } do
		for _, code in list do
			if table.find(self.order, code) and not table.find(order, code) then
				table.insert(order, code)
			end
		end
	end
	self.order = order
	self:_buildSlots()
	self:_resetClock(now)
	return true
end

-- A pick the league database has and this game doesn't, for example after this game's save was lost.
function Engine:adopt(pick: Pick, now: number): boolean
	local slot = self.slots[pick.overall]
	if not slot or self.picks[pick.overall] or (self.pending and self.pending.overall == pick.overall) then
		return false
	end
	slot.team = pick.team
	slot.skipped = nil
	self.picks[pick.overall] = pick
	local _, index = self:findProspect(pick.id)
	if index then
		table.remove(self.prospects, index)
	end
	if self.phase == "setup" then
		self.phase = "paused"
	end
	if self.current == pick.overall then
		self:_advance(now)
	end
	return true
end

-- ---------------------------------------------------------------- saving
-- Lists with gaps and number keys don't survive JSON, so picks are saved as a plain list.
function Engine:save(now: number): any
	local picks = {}
	for _, p in self.picks do
		table.insert(picks, p)
	end
	return {
		phase = self.phase,
		rounds = self.rounds,
		snake = self.snake,
		secondsPerPick = self.secondsPerPick,
		whenTimeRunsOut = self.whenTimeRunsOut,
		order = self.order,
		slots = self.slots,
		picks = picks,
		current = self.current,
		remaining = self:timeLeft(now),
		pending = self.pending,
		prospects = self.prospects,
		rosters = self.rosters,
		removed = self.removed,
		known = self.known,
	}
end

-- A restored draft comes back paused, so nobody loses time to a server restart.
function Engine:load(data: any)
	self.phase = if data.phase == "live" then "paused" else data.phase
	self.rounds = data.rounds
	self.snake = data.snake
	self.secondsPerPick = data.secondsPerPick
	self.whenTimeRunsOut = data.whenTimeRunsOut or self.whenTimeRunsOut
	self.order = data.order
	self.slots = data.slots
	self.picks = {}
	for _, p in data.picks do
		self.picks[p.overall] = p
	end
	self.current = data.current
	self.remaining = data.remaining
	self.pending = data.pending
	self.prospects = data.prospects
	self.rosters = data.rosters
	self.removed = data.removed or {}
	self.known = data.known or {}
	self.deadline = nil
	self.expired = false
end

return Engine
