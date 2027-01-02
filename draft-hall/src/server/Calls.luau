--!strict
-- The crowd's game: while a team is on the clock, anyone else can call who they'll take. Right calls count up over the
-- draft. What the crowd thinks is shown as percentages; who called what is never sent to anyone else.
local Calls = {}

type Call = { name: string, id: string, player: string }

local overall = 0 -- the pick the open calls are for
local open: { [string]: Call } = {} -- user ID -> their call
local scores: { [string]: { name: string, right: number, total: number } } = {}
local settled: { [string]: { right: { string }, wrong: { string } } } = {} -- pick number -> who was right, so an undo can take it back
Calls.changed = false

local function at(pick: number)
	if overall ~= pick then
		overall, open = pick, {}
	end
end

function Calls.make(userId: string, name: string, pick: number, id: string, player: string)
	at(pick)
	open[userId] = { name = name, id = id, player = player }
	Calls.changed = true
end

-- The name is out. Returns everyone who called it, with how many they have right now, and how many people called at all.
function Calls.settle(pick: number, id: string): ({ { id: string, right: number } }, number)
	at(pick)
	local winners, total = {}, 0
	local book = { right = {}, wrong = {} }
	for userId, call in open do
		total += 1
		local s = scores[userId] or { name = call.name, right = 0, total = 0 }
		s.name = call.name
		s.total += 1
		if call.id == id then
			s.right += 1
			table.insert(winners, { id = userId, right = s.right })
			table.insert(book.right, userId)
		else
			table.insert(book.wrong, userId)
		end
		scores[userId] = s
	end
	if total > 0 then
		settled[tostring(pick)] = book
	end
	open = {}
	Calls.changed = true
	return winners, total
end

-- An undone pick doesn't count.
function Calls.undo(pick: number)
	local book = settled[tostring(pick)]
	if not book then
		return
	end
	settled[tostring(pick)] = nil
	for _, list in { book.right, book.wrong } do
		for _, userId in list do
			local s = scores[userId]
			if s then
				s.total -= 1
				if list == book.right then
					s.right -= 1
				end
				if s.total <= 0 then
					scores[userId] = nil
				end
			end
		end
	end
	Calls.changed = true
end

function Calls.reset()
	overall, open, scores, settled = 0, {}, {}, {}
	Calls.changed = true
end

-- What everyone may see: the three most called players, and the best callers so far.
function Calls.payload(pick: number): any
	at(pick)
	local count: { [string]: { name: string, n: number } } = {}
	local total = 0
	for _, call in open do
		total += 1
		local c = count[call.id] or { name = call.player, n = 0 }
		c.n += 1
		count[call.id] = c
	end
	local top = {}
	for id, c in count do
		table.insert(top, { id = id, name = c.name, n = c.n })
	end
	table.sort(top, function(a, b)
		return if a.n ~= b.n then a.n > b.n else a.name < b.name
	end)
	local best = {}
	for userId, s in scores do
		if s.right > 0 then
			table.insert(best, { id = userId, name = s.name, right = s.right, total = s.total })
		end
	end
	table.sort(best, function(a, b)
		if a.right ~= b.right then
			return a.right > b.right
		elseif a.total ~= b.total then
			return a.total < b.total
		end
		return a.name < b.name
	end)
	return { overall = pick, total = total, top = table.move(top, 1, math.min(3, #top), 1, {}), best = table.move(best, 1, math.min(8, #best), 1, {}) }
end

function Calls.save(): any
	return { scores = scores, settled = settled }
end

function Calls.load(data: any?)
	overall, open = 0, {}
	scores = data and data.scores or {}
	settled = data and data.settled or {}
	Calls.changed = true
end

return Calls
