// /gm trade with menus: pick who you'd send, then who you'd get, then send it. Each step is in the buttons' own IDs,
// so nothing is kept between them and a restart doesn't lose a half-made trade.
//   gm:give:FROM:TO                who you'd send (menu), or "Nobody"
//   gm:get:FROM:TO:<give ids>      who you'd get (menu), or "Nobody"
//   gm:tsend:FROM:TO:<give>:<get>  send it
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } from 'discord.js';
import { LeagueError } from '../league.js';

const MOST = 3; // on each side, like the options of /gm trade
const button = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label.slice(0, 80)).setStyle(style);
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const stars = (p) => (p.stars === null || p.stars === undefined ? 'not rated' : `${p.stars}★`);
const listed = (ps) => (ps.length ? ps.map((p) => `**${p.name}** (${stars(p)})`).join(', ') : 'nobody');
const idsOf = (s) => String(s ?? '').split(',').filter(Boolean);

async function sides(office, from, to) {
  const { teams, cap } = await office.teamsWithRosters();
  const find = (code) => {
    const t = teams.find((x) => x.code === code);
    if (!t) throw new LeagueError('no_team', `There's no team called "${code}".`);
    return { ...t, can: t.roster.filter((p) => p.robloxUserId && p.role !== 'OWN').slice(0, 25) };
  };
  return { from: find(from), to: find(to), cap };
}
const menu = (id, text, players) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(text).setMinValues(1).setMaxValues(Math.min(MOST, players.length)).addOptions(players.map((p) => ({ label: p.name.slice(0, 100), description: stars(p), value: String(p.robloxUserId) }))));
const capLine = (t, cap) => `${t.name}: ${t.capUsed}/${cap}★`;

/** The first step. */
export async function startTrade(office, { team, toTeam }) {
  if (team === toTeam) throw new LeagueError('bad_trade', 'Pick another team to trade with.');
  const { from, to, cap } = await sides(office, team, toTeam);
  if (!from.can.length && !to.can.length) throw new LeagueError('bad_trade', 'Neither team has a player to trade yet.');
  if (!from.can.length) return pickTheirs({ from, to, cap }, []);
  return { content: `Trade with the **${to.name}**. Who would you send?\n${capLine(from, cap)} · ${capLine(to, cap)}`, components: [menu(`gm:give:${from.code}:${to.code}`, 'Players you would send', from.can), row(button(`gm:give:${from.code}:${to.code}`, 'Nobody'))] };
}
function pickTheirs({ from, to, cap }, give) {
  const ids = give.map((p) => p.robloxUserId).join(',');
  const more = [];
  if (to.can.length) more.push(menu(`gm:get:${from.code}:${to.code}:${ids}`, 'Players you would get', to.can));
  const buttons = [...(give.length ? [button(`gm:get:${from.code}:${to.code}:${ids}`, 'Nobody')] : []), button(`gm:trade:${from.code}:${to.code}`, 'Start over')];
  return { content: `You send ${listed(give)}. Who would you get from the **${to.name}**?\n${capLine(from, cap)} · ${capLine(to, cap)}`, components: [...more, row(...buttons)] };
}

/** One press in the trade. Returns what to show next. */
export async function tradeStep(office, interaction, actor) {
  const [, what, a, b, giveIds, getIds] = interaction.customId.split(':');
  await office.assertCanManage(actor, a);
  if (what === 'trade') return startTrade(office, { team: a, toTeam: b });
  const all = await sides(office, a, b);
  const pick = (team, ids) => ids.map((id) => {
    const p = team.can.find((x) => String(x.robloxUserId) === id);
    if (!p) throw new LeagueError('not_on_team', `A player in this trade isn't on the ${team.name} any more. Start again with /gm trade.`);
    return p;
  });
  const chosen = interaction.values ?? []; // none = the "Nobody" button
  if (what === 'give') return pickTheirs(all, pick(all.from, chosen));
  const give = pick(all.from, idsOf(giveIds)), get = pick(all.to, what === 'get' ? chosen : idsOf(getIds));
  const ids = (ps) => ps.map((p) => p.robloxUserId).join(',');
  if (what === 'get') {
    return { content: `Send the **${all.to.name}** this trade?\nYou send: ${listed(give)}\nYou get: ${listed(get)}`, components: [row(button(`gm:tsend:${a}:${b}:${ids(give)}:${ids(get)}`, 'Send offer', ButtonStyle.Success), button(`gm:trade:${a}:${b}`, 'Start over'))] };
  }
  await office.offerTrade({ team: a, toTeam: b, give: idsOf(giveIds), get: idsOf(getIds), actor });
  return { content: `Trade offer sent to the **${all.to.name}**.\nYou send: ${listed(give)}\nYou get: ${listed(get)}\nThey have 3 days to answer. Take it back with \`/gm offers\`.`, components: [] };
}
