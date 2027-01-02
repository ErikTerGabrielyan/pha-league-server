// /reminders: the switch for game reminders (src/reminders.js), and who has checked in.
import { EmbedBuilder, MessageFlags } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { isStaff } from './office-bot.js';
import { lacking } from './post-commands.js';
import { theme } from './theme.js';

const only = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const KIND = { checkin: 'Check-in', last_call: 'Last call', tipoff: 'Starting soon', start: 'Tip-off', today: 'Games today' };
const hoursText = (h) => `${h} hour${h === 1 ? '' : 's'}`;

export async function handleReminders(interaction, { reminders, settings }) {
  if (!isStaff(interaction)) return only(interaction, `Only ${config.transactionRoleNames.join(' or ')} can use /reminders.`);
  const sub = interaction.options.getSubcommand();
  if (sub === 'on') {
    const channel = interaction.options.getChannel('channel', true);
    if (config.resultsChannelIds.includes(channel.id)) return only(interaction, `<#${channel.id}> is where the game posts results. Pick another channel for reminders.`);
    const lacks = lacking(channel, interaction.guild.members.me, false);
    if (lacks.length) return only(interaction, `I can't post in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then try again.`);
    const was = await settings.reminders();
    const hours = interaction.options.getInteger('hours_before') ?? was.hours;
    const lastCall = interaction.options.getInteger('last_call') ?? was.lastCall;
    if (lastCall >= hours * 60) return only(interaction, 'The last call has to come after the first reminder. Use fewer minutes, or more hours.');
    await settings.setReminders({ on: true, channel: channel.id, hours, lastCall, players: interaction.options.getInteger('players') ?? was.players });
    const { season } = await reminders.status();
    return only(
      interaction,
      `Reminders are on. Both teams get pinged in <#${channel.id}> ${hoursText(hours)} before each game on /schedule, with check-in buttons${lastCall ? `, and anyone who hasn't answered gets a last call ${lastCall} minutes before` : ''}.${season.test ? ` They stay quiet for now, because **${season.name}** is a test season.` : ` That includes games starting in the next ${hoursText(hours)}.`}`
    );
  }
  if (sub === 'off') {
    await settings.setReminders({ on: false });
    return only(interaction, 'Reminders are off. Check-in messages already sent still work.');
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (sub === 'preview') return interaction.editReply((await reminders.preview(interaction.channel)) ?? 'Nothing is scheduled, so there is no reminder to show yet.');
  if (sub === 'checkins') {
    try {
      return await interaction.editReply({ embeds: [await reminders.report(interaction.options.getString('game', true))] });
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      return interaction.editReply(err.message);
    }
  }
  const s = await reminders.status();
  const lines = [
    `**Switch**: ${s.on ? `on, in <#${s.channel}>` : 'off'}`,
    `**First reminder**: ${hoursText(s.hours)} before`,
    `**Last call**: ${s.lastCall ? `${s.lastCall} minutes before` : 'none'}`,
    `**Players a team needs**: ${s.players}`,
    `**Season**: ${s.season.name}${s.season.test ? ' (a test season, so nothing is sent)' : ''}`,
  ];
  if (s.last.length) lines.push('', '**Latest**', ...s.last.map((p) => `${KIND[p.kind] ?? p.kind} \`${p.game_id}\`: ${p.status}${p.note ? `, ${p.note}` : ''} · <t:${Math.floor(Number(p.updated_at) / 1000)}:R>`));
  return interaction.editReply({ embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  REMINDERS` }).setDescription(lines.join('\n').slice(0, 4000)).setFooter({ text: theme.footer })] });
}

export async function handleCheckinButton(interaction, { reminders }) {
  const [, gameId, at, said] = interaction.customId.split(':');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const r = await reminders.answer({ gameId, at, discordUserId: interaction.user.id, answer: said });
    return interaction.editReply(r.answer === 'in' ? "You're in. If that changes, press the other button." : "Got it, you can't make it. If that changes, press I'm in.");
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.editReply(err.message);
  }
}

/** Upcoming games first, then the newest ones with check-ins. */
export async function reminderAutocomplete(interaction, { office, league, db }) {
  const q = String(interaction.options.getFocused() ?? '').toLowerCase();
  const teams = Object.fromEntries((await league.listTeams(undefined, { all: true })).map((t) => [t.code, t.name]));
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const ahead = await office.upcoming({ limit: 100 });
  const known = new Set(ahead.map((g) => g.id));
  const answered = (await db('checkins').distinct('game_id')).map((r) => r.game_id).filter((id) => !known.has(id));
  const past = await db('games').whereIn('id', answered.slice(-500)).orderBy('starts_at', 'desc').limit(50);
  const choices = [...ahead.slice(0, 15), ...past.map((g) => ({ id: g.id, home: g.home, away: g.away, startsAt: Number(g.starts_at) })), ...ahead.slice(15)].map((g) => ({
    name: `${teams[g.away] ?? g.away} @ ${teams[g.home] ?? g.home} · ${g.startsAt ? when.format(g.startsAt) : 'no time'} ET`.slice(0, 100),
    value: g.id,
  }));
  await interaction.respond(choices.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25));
}

/** /game-times: where changed times, each day's games and the tip-off posts go. */
export async function handleGameTimes(interaction, { reminders, settings }) {
  if (!isStaff(interaction)) return only(interaction, `Only ${config.transactionRoleNames.join(' or ')} can use /game-times.`);
  const sub = interaction.options.getSubcommand();
  if (sub === 'off') {
    await settings.setGameTimes({ channel: '' });
    return only(interaction, `Game time posts are off.${config.scheduleChannelId ? ` Changed games are posted in <#${config.scheduleChannelId}> again.` : ''}`);
  }
  if (sub === 'preview') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return interaction.editReply((await reminders.tipoffPreview(interaction.channel, interaction.options.getBoolean('at_tipoff') ?? false)) ?? 'Nothing is scheduled, so there is no tip-off post to show yet.');
  }
  const channel = interaction.options.getChannel('channel', true);
  if (config.resultsChannelIds.includes(channel.id)) return only(interaction, `<#${channel.id}> is where the game posts results. Pick another channel for game times.`);
  const lacks = lacking(channel, interaction.guild.members.me, true);
  if (lacks.length) return only(interaction, `I can't post in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then try again.`);
  const was = await settings.gameTimes();
  const minutes = interaction.options.getInteger('minutes') ?? was.minutes;
  const ping = interaction.options.getBoolean('ping') ?? was.ping;
  const tipoff = interaction.options.getBoolean('at_tipoff') ?? was.tipoff;
  await settings.setGameTimes({ channel: channel.id, minutes, tipoff, ping });
  const { season } = await reminders.status();
  return only(
    interaction,
    `<#${channel.id}> now gets new times, postponed and cancelled games, each day's games at 10 AM Eastern${minutes ? `, a graphic ${minutes} minutes before each game${ping ? ' that pings both teams' : ', without a ping'}` : ''}${tipoff ? ', and a graphic at tip-off' : ''}.${season.test ? ` The daily list and tip-off posts wait until **${season.name}**, a test season, is over.` : ''}`
  );
}
