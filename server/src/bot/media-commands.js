// /media: the switch for the media bot (src/media-desk.js), which covers season games on its own.
import { EmbedBuilder, MessageFlags } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { isStaff } from './office-bot.js';
import { lacking } from './post-commands.js';
import { theme } from './theme.js';

const only = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const KIND = { featured: 'Game of the week', recap: 'Recap', preview: 'Matchup preview', weekly: 'Weekly roundup' };

export async function handleMedia(interaction, { desk, settings }) {
  if (!isStaff(interaction)) return only(interaction, `Only ${config.transactionRoleNames.join(' or ')} can use /media.`);
  if (!desk) return only(interaction, 'Graphics are off on this server.');
  const sub = interaction.options.getSubcommand();

  if (sub === 'on') {
    const channel = interaction.options.getChannel('channel', true);
    if (config.resultsChannelIds.includes(channel.id)) return only(interaction, `The game already posts every score in <#${channel.id}>, so each game would show up twice. Pick another channel.`);
    const lacks = lacking(channel, interaction.guild.members.me, true);
    if (lacks.length) return only(interaction, `I can't post in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then try again.`);
    await settings.setMediaBot({ on: true, channel: channel.id });
    const { season } = await desk.status();
    return only(
      interaction,
      season.test
        ? `The media bot is ready and will post in <#${channel.id}>, but it stays quiet for now: **${season.name}** is a test season. It starts by itself once you run /new-season for a real one.`
        : `The media bot is on. Games on /schedule get a preview and a recap in <#${channel.id}>, and every Monday there's a roundup and the Game of the Week. Nothing old gets posted.`
    );
  }
  if (sub === 'off') {
    await settings.setMediaBot({ on: false });
    return only(interaction, 'The media bot is off.');
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (sub === 'preview') {
    try {
      return await interaction.editReply((await desk.preview(interaction.options.getString('what', true))) ?? 'There are no games saved for that yet, so there is nothing to show.');
    } catch (err) {
      return interaction.editReply(`Couldn't make it: ${err.message}`);
    }
  }
  if (sub === 'post') {
    const r = await desk.postGame(interaction.options.getString('game', true));
    return interaction.editReply(r.ok ? `Posted in <#${r.channel}>.` : r.why);
  }
  if (sub === 'feature') {
    const id = interaction.options.getString('game');
    try {
      const g = await desk.featured.choose(id);
      return await interaction.editReply(g ? `That's the Game of the Week for the week of <t:${Math.floor(Number(g.starts_at) / 1000)}:D>. The Front Office and the website show it from that week's Monday, and the bot posts it then, or changes the post that's already up.` : "This week's Game of the Week is picked automatically again.");
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      return interaction.editReply(err.message);
    }
  }

  const s = await desk.status();
  const lines = [
    `**Switch**: ${s.on ? `on, in <#${s.channel}>` : 'off'}`,
    `**Season**: ${s.season.name}${s.season.test ? ' (a test season, so nothing is covered)' : ''}`,
    '**Covers**: games on /schedule between two current teams',
  ];
  if (s.last.length) lines.push('', '**Latest**', ...s.last.map((p) => `${KIND[p.kind] ?? p.kind} \`${p.ref}\`: ${p.status}${p.note ? `, ${p.note}` : ''} · <t:${Math.floor(Number(p.updated_at) / 1000)}:R>`));
  return interaction.editReply({ embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  MEDIA BOT` }).setDescription(lines.join('\n').slice(0, 4000)).setFooter({ text: theme.footer })] });
}

/** Suggests the newest finished games for /media post. */
export async function mediaAutocomplete(interaction, { office, league }) {
  const q = String(interaction.options.getFocused() ?? '').toLowerCase();
  const teams = Object.fromEntries((await league.listTeams(undefined, { all: true })).map((t) => [t.code, t.name]));
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (interaction.options.getSubcommand() === 'feature') {
    const { number: season } = await league.currentSeason();
    const next = (await office.upcoming({ season, limit: 100, includeLive: false })).map((g) => ({ name: `${teams[g.away] ?? g.away} @ ${teams[g.home] ?? g.home} · ${when.format(g.startsAt)} ET`.slice(0, 100), value: g.id }));
    return interaction.respond(next.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25));
  }
  const choices = (await office.recentResults({ limit: 50 })).map((g) => ({ name: `${teams[g.away] ?? g.away} ${g.awayScore} - ${g.homeScore} ${teams[g.home] ?? g.home} · ${when.format(g.startsAt)} ET`.slice(0, 100), value: g.id }));
  await interaction.respond(choices.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25));
}
