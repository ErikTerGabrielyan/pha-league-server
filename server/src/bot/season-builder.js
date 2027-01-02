// /schedule build, draft and clear: the Discord side of the season schedule maker (src/season-schedule.js).
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { LEAGUE_TZ, parseLeagueTime } from '../office.js';
import { nightText } from '../season-plan.js';
import { isStaff } from './office-bot.js';
import { theme } from './theme.js';

export const BUILD_COMMANDS = ['build', 'draft', 'clear', 'weeks', 'auto-release'];
const PREVIEW_GAMES = 12;
const noStaff = () => `Only ${config.transactionRoleNames.join(' or ')} can build the season.`;
const day = new Intl.DateTimeFormat('en-US', { timeZone: LEAGUE_TZ, weekday: 'short', month: 'short', day: 'numeric' });
const clock = new Intl.DateTimeFormat('en-US', { timeZone: LEAGUE_TZ, hour: 'numeric', minute: '2-digit' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The full draft as a text file, in league time. */
export function draftText(d, names) {
  const lines = [`${d.season.name}: ${plural(d.games.length, 'game')} over ${plural(d.weeks, 'week')}. Times are Eastern.`];
  let week = 0, date = '';
  for (const g of d.games) {
    if (g.week !== week) { week = g.week; date = ''; lines.push('', `WEEK ${week}`); }
    if (day.format(g.at) !== date) { date = day.format(g.at); lines.push(date); }
    lines.push(`  ${clock.format(g.at).padEnd(9)} ${names[g.away] ?? g.away} @ ${names[g.home] ?? g.home}${g.primetime ? '  [PRIMETIME]' : ''}`);
  }
  return lines.join('\n');
}

export function draftMessage(d, names) {
  const counts = Object.values(d.perTeam);
  const low = Math.min(...counts), high = Math.max(...counts);
  const first = d.games.slice(0, PREVIEW_GAMES);
  const notes = [];
  if (d.season.test) notes.push(`These games would go in **${d.season.name}**, which is a test season. For the real one, run \`/new-season\` first and build again.`);
  if (low !== high) notes.push(`Not every team gets the same number of games: ${Object.entries(d.perTeam).filter(([, c]) => c === low).map(([t]) => names[t] ?? t).slice(0, 5).join(', ')} ${low === high - 1 && counts.filter((c) => c === low).length === 1 ? 'gets' : 'get'} ${low}.`);
  if (d.already) notes.push(`${plural(d.already, 'game')} already on the schedule will stay. This draft works around ${d.already === 1 ? 'it' : 'them'}.`);
  const list = (codes) => codes.map((t) => names[t] ?? t).join(', ');
  const ahead = {};
  for (const g of d.games) { ahead[g.home] = (ahead[g.home] ?? 0) + 1; ahead[g.away] = (ahead[g.away] ?? 0) - 1; }
  const tilted = Object.keys(ahead).filter((t) => Math.abs(ahead[t] + (d.before?.[t] ?? 0)) > 1);
  const primetime = d.games.filter((g) => g.primetime).length;
  if (tilted.length) notes.push(`With the games already on the schedule, home and away can't come out even for ${list(tilted)}.`);
  if (d.noPrimetime?.length) notes.push(`There's no primetime game for ${list(d.noPrimetime)}. Add more primetime start times and build again.`);
  const sides = counts.every((c) => c % 2 === 0) ? 'as many home as away games' : 'home and away games even, or one apart when the number is odd';
  const embed = new EmbedBuilder()
    .setColor(theme.accent)
    .setAuthor({ name: `${theme.brand}  ·  SCHEDULE DRAFT` })
    .setTitle(`${d.season.name}: ${plural(d.games.length, 'game')} over ${plural(d.weeks, 'week')}`)
    .setDescription(
      [
        `**${plural(counts.length, 'team')}**, ${low === high ? plural(low, 'game') : `${low} to ${high} games`} each, ${day.format(d.games[0].at)} to ${day.format(d.games.at(-1).at)}`,
        ...(tilted.length ? [] : [`Every team gets ${sides}`]),
        ...(d.primetimeAt ? [`⭐ ${plural(primetime, 'primetime game')}, ${nightText(d.primetimeAt)}${d.noPrimetime.length ? '' : '. Every team has at least one'}`] : []),
        ...(d.groups.length > 1 ? d.groups.map((g, i) => `Group ${i + 1}: ${g.join(', ')}`) : []),
        '',
        ...first.map((g) => `Week ${g.week} · <t:${Math.floor(g.at / 1000)}:f> · ${names[g.away] ?? g.away} @ ${names[g.home] ?? g.home}${g.primetime ? ' ⭐' : ''}`),
        ...(d.games.length > first.length ? [`and ${d.games.length - first.length} more in the file`] : []),
      ].join('\n').slice(0, 4000)
    )
    .setFooter({ text: 'Only you can see this. Nothing is on the schedule yet.' });
  if (notes.length) embed.addFields({ name: 'Heads up', value: notes.join('\n').slice(0, 1024) });
  const button = (what, label, style) => new ButtonBuilder().setCustomId(`season:${what}:${d.id}`).setLabel(label).setStyle(style);
  const row = new ActionRowBuilder().addComponents(
    button('weekly', 'Save and release week by week', ButtonStyle.Success),
    button('add', 'Show all now, no post', ButtonStyle.Primary),
    ...(config.scheduleChannelId ? [button('post', 'Show all now and post it', ButtonStyle.Primary)] : []),
    button('shuffle', 'Shuffle', ButtonStyle.Secondary),
    button('discard', 'Discard', ButtonStyle.Secondary)
  );
  return { content: '', embeds: [embed], components: [row], files: [new AttachmentBuilder(Buffer.from(draftText(d, names)), { name: 'schedule-draft.txt' })], attachments: [] };
}

/** The weeks still hidden, and buttons to release the next one. */
export function weeksMessage(weeks, auto, names, season) {
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const lines = weeks.slice(0, 20).map((w) => `**Week ${w.week}**: ${plural(w.games.length, 'game')}, ${day.format(w.games[0].startsAt)} to ${day.format(w.games.at(-1).startsAt)}${w.at ? ` · out <t:${Math.floor(w.at / 1000)}:f>` : ''}`);
  const next = weeks[0];
  const games = weeks.flatMap((w) => w.games.map((g) => ({ home: g.home, away: g.away, at: g.startsAt, week: g.week, primetime: g.primetime })));
  const release = (what, label, style) => new ButtonBuilder().setCustomId(`season:${what}:${season.number}.${next.week}`).setLabel(label).setStyle(style);
  return {
    content: '',
    embeds: [
      new EmbedBuilder()
        .setColor(theme.accent)
        .setAuthor({ name: `${theme.brand}  ·  UNRELEASED WEEKS` })
        .setDescription([`Automatic release: ${auto.on ? `${DAYS[auto.day]} ${clock.format(parseLeagueTime(`2027-01-01 ${auto.time}`))}${auto.post ? '' : ', without a post'}` : 'off. Turn it on with `/schedule auto-release`'}`, '', ...lines].join('\n'))
        .setFooter({ text: 'Only staff can see these games' }),
    ],
    components: [
      new ActionRowBuilder().addComponents(
        ...(config.scheduleChannelId ? [release('weekpost', `Release week ${next.week} and post it`, ButtonStyle.Success)] : []),
        release('week', `Release week ${next.week}, no post`, ButtonStyle.Secondary)
      ),
    ],
    files: [new AttachmentBuilder(Buffer.from(draftText({ season, games, weeks: weeks.length }, names)), { name: 'unreleased-weeks.txt' })],
    attachments: [],
  };
}

const teamNames = async (league) => Object.fromEntries((await league.listTeams(undefined, { all: true })).map((t) => [t.code, t.name]));

export async function handleSeasonBuild(interaction, { seasonSchedule, league }) {
  if (!isStaff(interaction)) return interaction.reply({ content: noStaff(), flags: MessageFlags.Ephemeral });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const sub = interaction.options.getSubcommand();
  const s = (n) => interaction.options.getString(n);
  const i = (n) => interaction.options.getInteger(n);
  try {
    if (sub === 'clear') {
      const { season, games } = await seasonSchedule.toClear();
      if (!games.length) return interaction.editReply('The schedule maker has no upcoming games to remove.');
      return interaction.editReply({
        content: `Remove **${plural(games.length, 'game')}** the schedule maker added to ${season.name}? Played games stay, and so do games added with \`/schedule add\` or between owners. Nothing gets posted.`,
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('season:clear:yes').setLabel(`Remove ${plural(games.length, 'game')}`).setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('season:clear:no').setLabel('Keep them').setStyle(ButtonStyle.Secondary)
        )],
      });
    }
    if (sub === 'weeks' || sub === 'auto-release') {
      let content = '';
      if (sub === 'auto-release') {
        const a = await seasonSchedule.setAuto(s('when'), { post: interaction.options.getBoolean('post') ?? true });
        content = a.on ? `Each week's games now come out by themselves${a.post && config.scheduleChannelId ? `, with one post in <#${config.scheduleChannelId}>` : ', without a post'}. A week whose time has already passed comes out within a minute.` : 'Automatic release is off. Release weeks yourself with `/schedule weeks`.';
      }
      const weeks = await seasonSchedule.hidden();
      if (!weeks.length) return interaction.editReply(content || "Every game is released. To keep later weeks hidden, press \"Save and release week by week\" when you build a season.");
      return interaction.editReply({ ...weeksMessage(weeks, await seasonSchedule.auto(), await teamNames(league), await seasonSchedule.seasonNow()), content });
    }
    const d = sub === 'draft'
      ? await seasonSchedule.current()
      : await seasonSchedule.build({ start: s('start'), nights: s('nights'), teams: s('teams'), skip: s('skip'), timesEach: i('times_each'), timesOther: i('times_other'), gamesPerTeam: i('games_per_team'), series: i('series'), perWeek: i('per_week'), perNight: i('per_night'), atOnce: i('at_once'), primetime: s('primetime'), primetimeWeek: i('primetime_per_week') });
    if (!d) return interaction.editReply('There is no draft right now. Make one with `/schedule build`.');
    return interaction.editReply(draftMessage(d, await teamNames(league)));
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.editReply({ content: err.message, allowedMentions: { parse: [] } });
  }
}

export async function handleSeasonButton(interaction, { seasonSchedule, league }) {
  if (!isStaff(interaction)) return interaction.reply({ content: noStaff(), flags: MessageFlags.Ephemeral });
  const [, what, id] = interaction.customId.split(':');
  const actor = { discordUserId: interaction.user.id, staff: true };
  const done = (content) => interaction.editReply({ content, embeds: [], components: [], attachments: [] });
  await interaction.deferUpdate();
  try {
    if (what === 'clear') {
      if (id !== 'yes') return done('Nothing was removed.');
      return done(`Removed ${plural((await seasonSchedule.clear(actor)).length, 'game')}.`);
    }
    if (what === 'shuffle') return interaction.editReply(draftMessage(await seasonSchedule.reshuffle(id), await teamNames(league)));
    if (what === 'discard') {
      await seasonSchedule.discard(id);
      return done('Draft discarded.');
    }
    if (what === 'week' || what === 'weekpost') {
      const [season, week] = id.split('.').map(Number);
      if (season !== (await seasonSchedule.seasonNow()).number) throw new LeagueError('stale_draft', 'That was for another season.');
      const out = await seasonSchedule.release(week, { announce: what === 'weekpost', actor });
      if (!out.length) return done(`Week ${week} was already released.`);
      return done(`Week ${week} is out: ${plural(out.length, 'game')}.${what === 'weekpost' ? ` One post goes to <#${config.scheduleChannelId}>.` : ''} Owners can offer each other new times now.`);
    }
    const { games } = await seasonSchedule.publish(id, { announce: what === 'post', weekly: what === 'weekly', actor });
    if (what === 'weekly') {
      const a = await seasonSchedule.auto();
      return done(`Saved **${plural(games.length, 'game')}**. Only staff can see them until each week is released. ${a.on ? 'Weeks come out by themselves; see when with `/schedule weeks`.' : 'Release one with `/schedule weeks`, or have them come out by themselves with `/schedule auto-release when:Mon 6pm`.'}`);
    }
    return done(`Added **${plural(games.length, 'game')}** to the schedule${what === 'post' ? `. One post for the whole season goes to <#${config.scheduleChannelId}>` : ''}. Move one with \`/schedule move\`, or take them all back with \`/schedule clear\`.`);
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.followUp({ content: err.message, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
}
