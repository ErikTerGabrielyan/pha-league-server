// Pick'ems and fantasy in Discord: /pickems with buttons, /leaderboard, /fantasy (your matchup) and staff's /play-setup.
// Only registered when PLAY_GAMES is on. Drafting and lineups are in the Hub.
//   play:pick:GAME:TEAM:PAGE   pick a winner        play:star:GAME:PAGE   the week's double        play:page:N
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { POINTS, REWARD_MIN_MANAGERS } from '../play/rules.js';
import { isStaff } from './office-bot.js';
import { theme } from './theme.js';

const PER_PAGE = 4; // a message holds five rows of buttons, and one is for turning pages
const day = (o, name, what) => o.setName(name).setDescription(`${what}, like 2027-03-28`).setMinLength(8).setMaxLength(10);

export const PLAY_COMMANDS = [
  new SlashCommandBuilder().setName('pickems').setDescription('Pick who wins the next games and earn Flickball Points').setContexts(InteractionContextType.Guild),
  new SlashCommandBuilder().setName('leaderboard').setDescription('Who has the most Flickball Points').setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('board').setDescription('Default: the whole season').addChoices({ name: 'Season', value: 'season' }, { name: 'This week', value: 'week' }, { name: 'Playoffs', value: 'playoffs' })),
  new SlashCommandBuilder().setName('fantasy').setDescription('Your fantasy matchup this week').setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('league').setDescription('Default: your season league').addChoices({ name: 'Season league', value: 'season' }, { name: 'Playoffs league', value: 'playoffs' })),
  new SlashCommandBuilder().setName('play-setup').setDescription("Staff: open pick'ems and fantasy, and set the dates they follow").setContexts(InteractionContextType.Guild).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('open').setDescription("Open pick'ems and fantasy for this season")
      .addStringOption((o) => day(o, 'regular_season_ends', 'The last day of the regular season')))
    .addSubcommand((s) => s.setName('playoffs').setDescription('Set the playoff dates and teams')
      .addStringOption((o) => day(o, 'first_day', 'The first day of the playoffs').setRequired(true))
      .addStringOption((o) => day(o, 'last_day', 'The last day of the playoffs').setRequired(true))
      .addStringOption((o) => o.setName('teams').setDescription('The playoff teams by code, like DCP NYH EDM KYO. Needed before playoff drafts').setMaxLength(200)))
    .addSubcommand((s) => s.setName('close').setDescription('Hide both. Picks and leagues are kept'))
    .addSubcommand((s) => s.setName('status').setDescription('The dates, and how many people play')),
].map((c) => c.toJSON());

const only = (content) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const embed = (title) => new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  ${title}` }).setFooter({ text: theme.footer });
const stamp = (ms, f = 'f') => `<t:${Math.floor(ms / 1000)}:${f}>`;
const safe = (s) => String(s).replace(/([_*~`|\\])/g, '\\$1');

export function createPlayBot({ play, league, linking }) {
  const me = async (interaction) => (await linking.getLinksByDiscord(interaction.user.id)).find((l) => l.linkType === 'main')?.robloxUserId ?? null;
  const names = async () => Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
  const mustLink = () => { throw new LeagueError('not_linked', 'Link your Roblox account with `/link` first, then you can play.'); };

  /** The page of open games, with this person's picks on the buttons. */
  async function page(user, n = 0) {
    const v = await play.view(user);
    if (!v.on) throw new LeagueError('not_open', "Pick'ems and fantasy aren't open right now.");
    const teams = await names();
    const open = v.games.filter((g) => g.open);
    const pages = Math.max(1, Math.ceil(open.length / PER_PAGE));
    n = Math.min(Math.max(0, n), pages - 1);
    const games = open.slice(n * PER_PAGE, (n + 1) * PER_PAGE);
    const mine = v.boards.season.me;
    const e = embed("PICK'EMS").setDescription([
      games.length ? `A right pick is ${POINTS.pick} points. ×2 doubles one pick a week. Picks lock when the game starts.` : 'There are no games to pick yet. Check back when the next week is released.',
      ...games.map((g) => `\n**${teams[g.awayId]?.name ?? g.awayId}** at **${teams[g.homeId]?.name ?? g.homeId}**${g.primetime ? ' ⭐' : ''}\n${stamp(g.at)} · ${stamp(g.at, 'R')}`),
      `\n${mine ? `You have **${mine.points}** Flickball Points and are #${mine.rank} this season.` : 'Make your first pick to get on the leaderboard.'}`,
    ].join('\n'));
    const button = (id, label, on, off = false) => new ButtonBuilder().setCustomId(id).setLabel(label.slice(0, 80)).setStyle(on ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(off);
    const rows = games.map((g) => {
      const against = (code) => v.me?.teamIds.some((t) => t !== code && [g.homeId, g.awayId].includes(t)) ?? false;
      return new ActionRowBuilder().addComponents(
        ...[g.awayId, g.homeId].map((c) => button(`play:pick:${g.id}:${c}:${n}`, teams[c]?.nick ?? c, g.mine?.teamId === c, against(c))),
        button(`play:star:${g.id}:${n}`, '×2', !!g.mine?.star, !g.mine)
      );
    });
    if (pages > 1) rows.push(new ActionRowBuilder().addComponents(button(`play:page:${n - 1}`, 'Earlier', false, n === 0), button(`play:page:${n + 1}`, 'Later', false, n === pages - 1)));
    return { embeds: [e], components: rows };
  }

  async function boardPost(which) {
    if (!(await play.setup()).on) throw new LeagueError('not_open', "Pick'ems and fantasy aren't open right now.");
    const list = await play.board(which);
    const title = { season: 'Season', week: 'This week', playoffs: 'Playoffs' }[which];
    return { embeds: [embed('FLICKBALL POINTS').setTitle(title).setDescription(list.slice(0, 15).map((r) => `**${r.rank}.** ${safe(r.name)} · **${r.points}** · ${r.right}-${r.wrong} picks${r.fantasy ? ` · ${r.fantasy} from fantasy` : ''}`).join('\n') || 'Nobody has any points yet.')], allowedMentions: { parse: [] } };
  }

  async function matchup(user, stage) {
    const v = await play.view(user);
    if (!v.on) throw new LeagueError('not_open', "Pick'ems and fantasy aren't open right now.");
    const l = v.fantasy[stage];
    if (!l) return only(`You aren't in a ${stage === 'season' ? 'season' : 'playoffs'} league yet. Make or join one in the Front Office.`);
    const called = Object.fromEntries(l.managers.map((m) => [m.id, safe(m.name)]));
    const e = embed('FANTASY').setTitle(l.name);
    if (l.status === 'open') return { embeds: [e.setDescription(`${l.managers.length} of ${l.size} managers are in. Friends join in the Front Office with the code \`${l.code}\`.${l.draftAt ? `\nThe draft is ${stamp(l.draftAt)}.` : ''}`)], flags: MessageFlags.Ephemeral };
    if (l.status === 'drafting') return { embeds: [e.setDescription(`The draft is on, pick ${l.draft.overall}. **${called[l.draft.onClock]}** picks until ${stamp(l.draft.endsAt, 'T')}. Draft in the Front Office.`)], flags: MessageFlags.Ephemeral };
    const team = (id) => [...l.scores[id].starters.map((p) => `${safe(p.name)} · **${p.points}**${p.cameOn ? ' (from the bench)' : ''}`), `__Total: ${l.scores[id].points}__`].join('\n');
    const m = l.stage === 'season' ? l.weeks.find((w) => w.week === l.week)?.matchups.find((x) => x.a === v.me.id || x.b === v.me.id) : null;
    const ids = [v.me.id, ...(m ? [m.a === v.me.id ? m.b : m.a].filter(Boolean) : [])];
    e.addFields(ids.map((id) => ({ name: called[id] ?? id, value: team(id).slice(0, 1024), inline: true })));
    if (m && m.b === null) e.addFields({ name: 'League average', value: `__Total: ${m.pb}__`, inline: true });
    e.setDescription(l.champion ? `🏆 **${called[l.champion]}** won the league.` : l.table.map((r, i) => `${i + 1}. ${called[r.id]} · ${l.stage === 'season' ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ''} · ` : ''}${r.points}`).join('\n'));
    return { embeds: [e], flags: MessageFlags.Ephemeral };
  }

  async function staff(interaction) {
    if (!isStaff(interaction)) return only(`Only ${config.transactionRoleNames.join(' or ')} can use /play-setup.`);
    const o = interaction.options;
    const sub = o.getSubcommand();
    if (sub === 'close') {
      await play.configure({ on: false });
      return only("Pick'ems and fantasy are closed. Every pick and league is kept.");
    }
    if (sub === 'open') await play.configure({ on: true, regularEnd: o.getString('regular_season_ends') ?? undefined });
    if (sub === 'playoffs') await play.configure({ playoffsFirst: o.getString('first_day', true), playoffsEnd: o.getString('last_day', true), playoffTeams: o.getString('teams')?.split(/[\s,;]+/).filter(Boolean) });
    const s = await play.setup();
    const list = s.on ? await play.board('season') : [];
    return only([
      `**Pick'ems and fantasy**: ${s.on ? 'open' : 'closed'} for ${await play.seasonName()}`,
      `**Regular season ends**: ${s.regularEnd ?? 'not set'}`,
      `**Playoffs**: ${s.playoffsFirst ? `${s.playoffsFirst} to ${s.playoffsEnd}` : 'not set'}${s.playoffTeams.length ? `, with ${s.playoffTeams.join(', ')}` : s.playoffsFirst ? '. Playoffs leagues open once you add the teams' : ''}`,
      ...(s.on ? [`**Players on the leaderboard**: ${list.length}`, `Fantasy leagues of ${REWARD_MIN_MANAGERS} or more managers give Flickball Points.`] : []),
    ].join('\n'));
  }

  const told = (interaction, err) => {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.editReply({ content: err.message, embeds: [], components: [] });
  };

  async function command(interaction) {
    const isPublic = interaction.commandName === 'leaderboard';
    await interaction.deferReply(isPublic ? {} : { flags: MessageFlags.Ephemeral });
    try {
      let out;
      if (isPublic) out = await boardPost(interaction.options.getString('board') ?? 'season');
      else if (interaction.commandName === 'play-setup') out = await staff(interaction);
      else {
        const user = (await me(interaction)) ?? mustLink();
        out = interaction.commandName === 'pickems' ? await page(user) : await matchup(user, interaction.options.getString('league') ?? 'season');
      }
      const { flags, ...payload } = out; // the reply is already private
      return await interaction.editReply(payload);
    } catch (err) {
      return told(interaction, err);
    }
  }

  async function buttons(interaction) {
    const [, what, a, b, c] = interaction.customId.split(':');
    await interaction.deferUpdate();
    try {
      const user = (await me(interaction)) ?? mustLink();
      const n = Number(what === 'page' ? a : what === 'pick' ? c : b) || 0;
      if (what !== 'page') {
        const g = (await play.view(user)).games?.find((x) => x.id === a);
        if (what === 'pick') await play.act({ user, action: 'pick', gameId: a, teamId: b, star: g?.mine?.star ?? false });
        else if (g?.mine) await play.act({ user, action: 'pick', gameId: a, teamId: g.mine.teamId, star: !g.mine.star });
      }
      return await interaction.editReply(await page(user, n));
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      return interaction.followUp(only(err.message));
    }
  }
  return { command, buttons, page };
}
