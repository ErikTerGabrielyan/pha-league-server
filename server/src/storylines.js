// League storylines: what a result means, worked out from every game on record. Streaks, upsets, the season series,
// season highs, career milestones, and comebacks when the game was covered live. Each one is a true sentence made
// from saved numbers, so the recap can use it whether Claude or the template writes the words.
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { winnerOf } from './league.js';
import { buildProfiles } from './profiles.js';
import { createWatch } from './watch.js';

const gunzip = promisify(zlib.gunzip);
const key = (s) => String(s ?? '').trim().toLowerCase();
const SAME_NIGHT_MS = 5 * 3600_000;
const MILESTONES = {
  pts: [100, 250, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000],
  ast: [100, 250, 500, 750, 1000, 1500, 2000],
  sv: [100, 250, 500, 750, 1000, 1500, 2000],
};
const STAT = { pts: 'points', ast: 'assists', sv: 'saves', int: 'interceptions' };
const owns = (name) => `${name}${/s$/i.test(name) ? "'" : "'s"}`;
/** "7.5 points, 2 assists and 3 takeaways a game, with a 21.5 PER", with the season when it's an older one. */
export function perGame(star) {
  const parts = star.stats.filter((s) => s.key !== 'svp' && s.key !== 'per' && s.value > 0).map((s) => `${s.value} ${s.value === 1 ? s.label.toLowerCase().replace(/^goals /, 'goal ').replace(/s$/, '') : s.label.toLowerCase()}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join('');
  const per = star.stats.find((s) => s.key === 'per')?.value;
  return `${list} a game${star.season ? ` in ${star.season}` : ''}${per != null ? `, with a ${per} PER` : ''}`;
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function createStorylines({ db, league, logger = console, watch = createWatch({ league }) }) {
  const names = async () => Object.fromEntries((await league.listTeams(db, { all: true })).map((t) => [t.code, t]));

  /** Every final of a season up to a moment, oldest first. */
  async function finals(season, until = Infinity) {
    const rows = await db('games').where({ season, status: 'final' });
    return rows
      .map((g) => ({ ...g, at: Number(g.starts_at ?? g.updated_at), home_score: Number(g.home_score), away_score: Number(g.away_score) }))
      .filter((g) => g.at <= until)
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }

  const winnerCode = (g) => ({ home: g.home, away: g.away })[winnerOf(g)] ?? null;
  const has = (g, team) => g.home === team || g.away === team;
  const marginOf = (g) => Math.abs(g.home_score - g.away_score);

  /** Record, point difference and streak (+3 = three straight wins, -2 = two straight losses) from a list of finals. */
  function form(games, team) {
    const f = { w: 0, l: 0, t: 0, pd: 0, streak: 0 };
    for (const g of games.filter((x) => has(x, team))) {
      const won = winnerCode(g);
      f.pd += (g.home === team ? 1 : -1) * (g.home_score - g.away_score);
      if (!won) { f.t++; f.streak = 0; continue; }
      const mine = won === team;
      f[mine ? 'w' : 'l']++;
      f.streak = mine ? Math.max(f.streak, 0) + 1 : Math.min(f.streak, 0) - 1;
    }
    f.gp = f.w + f.l + f.t;
    f.record = `${f.w}-${f.l}${f.t ? `-${f.t}` : ''}`;
    return f;
  }

  /** The only team in first place, by wins minus losses. Null when it's shared. */
  function soleLeader(games) {
    const teams = [...new Set(games.flatMap((g) => [g.home, g.away]))];
    const rows = teams.map((t) => ({ t, f: form(games, t) })).map((x) => ({ t: x.t, d: x.f.w - x.f.l })).sort((a, b) => b.d - a.d);
    return rows.length > 1 && rows[0].d > rows[1].d ? rows[0].t : null;
  }

  /** One row per player per game: someone who also kept goal has two stat lines. */
  async function playerGames(ids) {
    const out = new Map();
    for (let i = 0; i < ids.length; i += 400) {
      for (const l of await db('stat_lines').whereIn('game_id', ids.slice(i, i + 400))) {
        const k = `${l.game_id}|${key(l.player_name)}`;
        const p = out.get(k) ?? { game: l.game_id, team: l.team, name: l.player_name, id: l.roblox_user_id, pts: 0, ast: 0, sv: 0, ga: 0, int: 0, tka: 0 };
        for (const c of ['pts', 'ast', 'sv', 'ga', 'int', 'tka']) p[c] += Number(l[c] ?? 0);
        out.set(k, p);
      }
    }
    return [...out.values()];
  }

  /** Comebacks, big runs and late winners, from the plays the arena sent while the game was covered live. */
  async function fromPlays(g, teams) {
    if (!(await db.schema.hasTable('live_games'))) return [];
    const row = await db('live_games').where({ result_id: g.id }).first();
    const won = winnerCode(g);
    if (!row || !won) return [];
    const { plays } = JSON.parse(await gunzip(row.data));
    const lost = won === g.home ? g.away : g.home;
    const goals = (plays ?? []).filter((p) => p.type === 'goal' && p.sc && p.sc[won] !== undefined && p.sc[lost] !== undefined);
    const last = goals.at(-1);
    // A gap in the coverage would make up a story, so the plays have to end on the official score.
    if (!last || last.sc[won] !== Number(won === g.home ? g.home_score : g.away_score) || last.sc[lost] !== Number(won === g.home ? g.away_score : g.home_score)) return [];
    // So would a game an official restored (docs/GAME-SAVES.md): goals that were taken back, or coverage that starts partway through.
    const total = (p) => p.sc[won] + p.sc[lost];
    if (total(goals[0]) !== goals[0].pts || goals.some((p, i) => i && (p.sc[won] < goals[i - 1].sc[won] || p.sc[lost] < goals[i - 1].sc[lost]))) return [];
    const out = [];
    const W = teams[won].name, L = teams[lost].name;
    const hole = Math.max(...goals.map((p) => p.sc[lost] - p.sc[won]));
    if (hole >= 4) out.push({ weight: 95, who: won, text: `${W} trailed by ${hole} and came back to win.`, headline: `${W} erase a ${hole}-point deficit to beat ${L} ${last.sc[won]}-${last.sc[lost]}` });
    let run = { team: null, pts: 0 }, best = { pts: 0 }, prev = { [won]: 0, [lost]: 0 };
    for (const p of goals) {
      const team = p.sc[won] > prev[won] ? won : p.sc[lost] > prev[lost] ? lost : null;
      if (team) {
        const pts = p.sc[team] - prev[team];
        run = run.team === team ? { team, pts: run.pts + pts } : { team, pts };
        if (run.pts > best.pts) best = { ...run };
      }
      prev = p.sc;
    }
    if (best.pts >= 7) out.push({ weight: 62, who: best.team, text: `${teams[best.team].name} scored ${best.pts} unanswered points at one stage.` });
    // The goal that put the winners ahead for good.
    let ahead = null;
    goals.forEach((p, i) => {
      const before = goals[i - 1]?.sc ?? { [won]: 0, [lost]: 0 };
      if (before[won] <= before[lost] && p.sc[won] > p.sc[lost]) ahead = p;
      else if (p.sc[won] <= p.sc[lost]) ahead = null;
    });
    if (ahead?.p && !ahead.own && ahead.pd >= 2 && marginOf(g) <= 3) {
      const when = ahead.pd > 2 ? 'in overtime' : `${mmss(ahead.ck)} into the second half`;
      out.push({ weight: 80, who: key(ahead.p), text: `${ahead.p} scored the goal that put ${W} ahead for good, ${when}.` });
    }
    return out;
  }

  /** Storylines for one final, biggest first, at most four. Never throws: a recap without them is still a recap. */
  async function forGame(gameId, { max = 4 } = {}) {
    try {
      const g = await db('games').where({ id: String(gameId) }).first();
      if (!g || g.status !== 'final') return [];
      const all = await finals(Number(g.season), Number(g.starts_at ?? g.updated_at));
      const now = all.find((x) => x.id === g.id);
      const upTo = all.slice(0, all.indexOf(now) + 1);
      const found = [...teamAngles(now, upTo, await names()), ...(await playerAngles(now, upTo)), ...(await fromPlays(now, await names()))];
      const perWho = new Map();
      return found
        .sort((a, b) => b.weight - a.weight)
        .filter((a) => {
          const n = (perWho.get(a.who) ?? 0) + 1;
          perWho.set(a.who, n);
          return n <= 2;
        })
        .slice(0, max)
        .map(({ text, headline }) => (headline && headline.length <= 110 ? { text, headline } : { text }));
    } catch (err) {
      logger.warn(`[media] storylines for ${gameId}: ${err.message}`);
      return [];
    }
  }

  function teamAngles(g, upTo, teams) {
    const out = [];
    const won = winnerCode(g);
    if (!won || g.decided) return out; // a tie or a forfeit
    const lost = won === g.home ? g.away : g.home;
    const before = upTo.slice(0, -1);
    const W = teams[won].name, L = teams[lost].name;
    const score = `${Math.max(g.home_score, g.away_score)}-${Math.min(g.home_score, g.away_score)}`;
    const w0 = form(before, won), l0 = form(before, lost), w1 = form(upTo, won), l1 = form(upTo, lost);

    if (l0.streak >= 3) out.push({ weight: 88, who: lost, text: `${W} ended ${owns(L)} ${l0.streak}-game winning streak.`, headline: `${W} snap ${owns(L)} ${l0.streak}-game streak, ${score}` });
    if (w0.gp >= 4 && l0.gp >= 4 && w0.w / w0.gp <= 0.4 && l0.w / l0.gp >= 0.6)
      out.push({ weight: 86, who: won, text: `It was an upset: ${W} came in ${w0.record}, and ${L} came in ${l0.record}.`, headline: `Upset: ${W} take down ${L} ${score}` });
    if (w0.w === 0 && w0.gp >= 2) out.push({ weight: 78, who: won, text: `It was ${owns(W)} first win of the season, after ${w0.gp} tries.`, headline: `${W} get their first win, ${score} over ${L}` });
    if (l1.streak <= -3) out.push({ weight: 50 - Math.max(l1.streak, -10), who: lost, text: `${L} have lost ${-l1.streak} in a row and are ${l1.record}.` });
    if (upTo.length >= 6 && soleLeader(upTo) === won && soleLeader(before) !== won) out.push({ weight: 76, who: won, text: `The win puts ${W} alone in first place at ${w1.record}.`, headline: `${W} take over first place with ${score} win` });

    // The same two teams, tonight and this season.
    const meetings = upTo.filter((x) => has(x, won) && has(x, lost));
    const tonight = meetings.filter((x) => g.at - x.at <= SAME_NIGHT_MS);
    const count = (list) => [list.filter((x) => winnerCode(x) === won).length, list.filter((x) => winnerCode(x) === lost).length];
    const swept = tonight.length >= 2 && count(tonight)[0] === tonight.length;
    if (w1.streak >= 3 && !(swept && w1.streak === tonight.length)) {
      const perfect = w1.l + w1.t === 0;
      out.push({ weight: 60 + Math.min(w1.streak, 12) * 2, who: won, text: perfect ? `${W} are still unbeaten at ${w1.record}.` : `${W} have won ${w1.streak} in a row.`, headline: perfect ? `${W} stay perfect, beat ${L} ${score}` : `${W} make it ${w1.streak} straight, beat ${L} ${score}` });
    }
    if (tonight.length >= 2) {
      const [a, b] = count(tonight);
      if (swept) out.push({ weight: 58 + a * 3, who: won, text: a === 2 ? `${W} have beaten ${L} twice tonight.` : `${W} have won all ${a} games against ${L} tonight${w1.l + w1.t === 0 ? `, and are ${w1.record} on the season` : ''}.`, ...(a >= 3 ? { headline: `${W} make it ${a} for ${a} against ${L}, ${score}` } : {}) });
      else if (a === b) out.push({ weight: 57, who: won, text: `${W} answered back: the two teams have won ${a} each tonight.` });
      else if (a > b) out.push({ weight: 60, who: won, text: `${W} took the night ${a}-${b} in games.` });
    }
    if (meetings.length > tonight.length) {
      const [a, b] = count(meetings);
      out.push({ weight: 45, who: lost, text: a === b ? `The season series is even at ${a}-${b}.` : a > b ? `${W} lead the season series ${a}-${b}.` : `${L} still lead the season series ${b}-${a}.` });
    }
    if (before.length >= 8 && marginOf(g) >= 6 && before.every((x) => marginOf(x) < marginOf(g))) out.push({ weight: 74, who: won, text: `The ${marginOf(g)}-point margin is the biggest of the season.` });
    return out;
  }

  async function playerAngles(g, upTo) {
    const out = [];
    const lines = await playerGames(upTo.map((x) => x.id));
    const order = new Map(upTo.map((x, i) => [x.id, i]));
    const mine = lines.filter((p) => p.game === g.id);
    const earlier = lines.filter((p) => p.game !== g.id);

    const season = await db('seasons').where({ number: Number(g.season) }).first();
    const pub = season?.is_test ? null : await league.publicLeague();
    const profiles = pub && buildProfiles(pub);
    // Career totals cover everything on record, so take back any game played after this one.
    const later = pub ? await playerGames((await finals(Number(g.season))).slice(upTo.length).map((x) => x.id)) : [];

    for (const p of mine) {
      const own = earlier.filter((x) => key(x.name) === key(p.name)).sort((a, b) => order.get(a.game) - order.get(b.game));
      const opp = p.team === g.home ? g.away : g.home;
      for (const [c, floor] of [['pts', 8], ['sv', 8], ['int', 7]]) {
        if (p[c] < floor) continue;
        const word = STAT[c];
        if (upTo.length >= 8 && earlier.every((x) => x[c] < p[c]) && mine.every((x) => x === p || x[c] < p[c]))
          out.push({ weight: c === 'int' ? 70 : 84, who: key(p.name), text: `${owns(p.name)} ${p[c]} ${word} are the most by anyone in a game this season.`, ...(c === 'pts' ? { headline: `${p.name} sets the season high with ${p[c]} points` } : {}) });
        else if (own.length >= 3 && own.every((x) => x[c] < p[c])) out.push({ weight: c === 'int' ? 48 : 56, who: key(p.name), text: `${p[c]} ${word} is a season high for ${p.name}.` });
      }
      // Scoring streak, counting only games they played.
      let hot = 0;
      if (p.pts >= 7) for (const x of [...own].reverse()) if (x.pts >= 7) hot++; else break;
      if (hot >= 2) out.push({ weight: 52 + Math.min(hot, 8) * 2, who: key(p.name), text: `${p.name} has scored at least 7 in ${hot + 1} straight games.` });

      const prof = profiles?.find({ id: p.id, name: p.name });
      if (!prof) continue;
      for (const [c, marks] of Object.entries(MILESTONES)) {
        const after = prof.career[c] - later.filter((x) => key(x.name) === key(p.name)).reduce((a, x) => a + x[c], 0);
        const mark = marks.filter((m) => after >= m && after - p[c] < m).at(-1);
        if (mark) out.push({ weight: mark >= 500 ? 90 : 72, who: key(p.name), text: `${p.name} passed ${mark.toLocaleString('en-US')} career ${STAT[c]} and now has ${after.toLocaleString('en-US')}.`, ...(mark >= 500 ? { headline: `${p.name} reaches ${mark.toLocaleString('en-US')} career ${STAT[c]}` } : {}) });
      }
      if (p.pts >= 7 && prof.teams.includes(opp)) out.push({ weight: 54, who: key(p.name), text: `${p.name} scored ${p.pts} against a team they used to play for.` });
    }
    return out;
  }

  /** What to know before a game: both records and streaks, the season series, and who to watch. */
  async function matchup(game, { until = Date.now() } = {}) {
    const teams = await names();
    const all = await finals(Number(game.season), until);
    const lines = await playerGames(all.map((x) => x.id));
    const { home, away } = game;
    const meetings = all.filter((x) => has(x, home) && has(x, away));
    const sides = {};
    for (const code of [away, home]) {
      const f = form(all, code);
      const roster = new Set((await league.activeRoster(Number(game.season), code)).map((r) => key(r.name)));
      const sums = new Map();
      for (const p of lines) {
        if (p.team !== code || (roster.size && !roster.has(key(p.name)))) continue; // someone who left isn't one to watch
        const s = sums.get(key(p.name)) ?? { name: p.name, gp: 0, pts: 0, ast: 0, sv: 0, ga: 0 };
        s.gp++;
        for (const c of ['pts', 'ast', 'sv', 'ga']) s[c] += p[c];
        sums.set(key(p.name), s);
      }
      const list = [...sums.values()];
      const star = await watch.star(Number(game.season), code, f.gp).catch((err) => void logger.warn(`[media] player to watch for ${code}: ${err.message}`));
      const per = (v, gp) => Math.round((v / gp) * 10) / 10;
      const scorer = list.filter((p) => p.pts > 0).sort((a, b) => b.pts - a.pts)[0];
      const keeper = list.filter((p) => p.sv > 0).sort((a, b) => b.sv - a.sv)[0];
      sides[code] = {
        record: f.record, gp: f.gp, w: f.w, streak: f.streak, pd: f.pd,
        scored: f.gp ? per(all.filter((x) => has(x, code)).reduce((a, x) => a + (x.home === code ? x.home_score : x.away_score), 0), f.gp) : null,
        scorer: scorer ? { name: scorer.name, pts: scorer.pts, per: per(scorer.pts, scorer.gp) } : null,
        keeper: keeper ? { name: keeper.name, sv: keeper.sv, pct: Math.round((keeper.sv / (keeper.sv + keeper.ga)) * 100) } : null,
        star: star ?? null,
      };
    }
    const wins = (t) => meetings.filter((x) => winnerCode(x) === t).length;
    const A = teams[away]?.name ?? away, H = teams[home]?.name ?? home;
    const notes = [];
    for (const [code, name] of [[away, A], [home, H]]) {
      const s = sides[code];
      if (s.gp >= 3 && s.streak === s.gp) notes.push(`${name} are unbeaten at ${s.record}.`);
      else if (s.streak >= 3) notes.push(`${name} have won ${s.streak} in a row.`);
      else if (s.streak <= -3) notes.push(`${name} have lost ${-s.streak} in a row and need one.`);
    }
    if (meetings.length) {
      const a = wins(away), h = wins(home), lastG = meetings.at(-1), lw = winnerCode(lastG);
      const lead = a === h ? `The season series is even at ${a}-${h}.` : `${a > h ? A : H} lead the season series ${Math.max(a, h)}-${Math.min(a, h)}.`;
      notes.push(`${lead}${lw ? ` ${lw === away ? A : H} won the last one ${Math.max(lastG.home_score, lastG.away_score)}-${Math.min(lastG.home_score, lastG.away_score)}.` : ''}`);
    } else if (all.length) notes.push('It is their first meeting of the season.');
    if (!sides[away].gp && !sides[home].gp) notes.push('Both teams are playing their first game of the season.');
    for (const code of [away, home]) {
      const s = sides[code].star;
      if (s?.stats.some((x) => x.value > 0)) notes.push(`Watch ${s.name} of ${teams[code]?.name ?? code}: ${perGame(s)}.`);
    }
    const season = await db('seasons').where({ number: Number(game.season) }).first();
    return { id: game.id, home, away, startsAt: Number(game.starts_at), venue: game.venue ?? null, stage: season?.name ?? `Season ${game.season}`, teams: { [away]: teams[away] ?? { code: away, name: away }, [home]: teams[home] ?? { code: home, name: home } }, sides, notes: notes.slice(0, 5) };
  }

  /** The week in a few sentences, from the games given (ids), plus where the season stands. */
  async function roundup({ season, since, until, only }) {
    const teams = await names();
    const all = await finals(season, until);
    const week = all.filter((g) => g.at >= since && (!only || only.has(g.id)));
    if (!week.length) return null;
    const name = (c) => teams[c]?.name ?? c;
    const sc = (g) => `${Math.max(g.home_score, g.away_score)}-${Math.min(g.home_score, g.away_score)}`;
    const notes = [];
    const played = [...new Set(week.flatMap((g) => [g.home, g.away]))];
    const forms = played.map((t) => ({ t, week: form(week, t), all: form(all, t) }));
    const best = [...forms].sort((a, b) => b.week.w - b.week.l - (a.week.w - a.week.l) || b.week.pd - a.week.pd)[0];
    if (best.week.w > 0) notes.push(`**Team of the week:** ${name(best.t)}, ${best.week.record}${best.week.pd > 0 ? ` with a +${best.week.pd} point difference` : ''}.`);
    const real = week.filter((g) => winnerCode(g) && !g.decided);
    const close = [...real].sort((a, b) => marginOf(a) - marginOf(b) || b.home_score + b.away_score - (a.home_score + a.away_score))[0];
    if (close && real.length > 1) notes.push(`**Closest game:** ${name(winnerCode(close))} beat ${name(winnerCode(close) === close.home ? close.away : close.home)} ${sc(close)}${Number(close.period) > 2 ? ' in overtime' : ''}.`);
    const lines = await playerGames(all.map((g) => g.id));
    const ids = new Set(week.map((g) => g.id));
    const top = lines.filter((p) => ids.has(p.game)).sort((a, b) => b.pts - a.pts)[0];
    if (top?.pts) notes.push(`**Top scoring game:** ${top.name}, ${top.pts} points for ${name(top.team)}.`);
    const hot = [...forms].sort((a, b) => b.all.streak - a.all.streak)[0];
    if (hot.all.streak >= 3) notes.push(`**Hot:** ${name(hot.t)} have won ${hot.all.streak} in a row.`);
    const cold = [...forms].sort((a, b) => a.all.streak - b.all.streak)[0];
    if (cold.all.streak <= -3) notes.push(`**Cold:** ${name(cold.t)} have lost ${-cold.all.streak} in a row.`);
    const totals = new Map();
    for (const p of lines) totals.set(key(p.name), { name: p.name, pts: (totals.get(key(p.name))?.pts ?? 0) + p.pts });
    const [lead, next] = [...totals.values()].sort((a, b) => b.pts - a.pts);
    if (lead?.pts && lead.pts !== next?.pts) notes.push(`**Scoring race:** ${lead.name} leads with ${lead.pts} points${next?.pts ? `, ${lead.pts - next.pts} ahead of ${next.name}` : ''}.`);
    const first = soleLeader(all);
    return { games: week.length, notes, leader: first ? name(first) : null };
  }

  return { forGame, matchup, roundup, finals, form };
}
