// /owner-reveal: staff line up new owners, look at each reveal in private, and post it when they want (src/owner-reveal.js).
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { isStaff } from './office-bot.js';
import { lacking } from './post-commands.js';
import { syncTeamRoles } from './team-roles.js';

const only = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const attach = (file) => ({ attachment: file, name: file.split(/[\\/]/).pop() });
const bullets = (list) => list.map((n) => `• ${n}`);

/** The channel staff picked, or else the one called franchise-owners. */
async function findChannel(guild, reveals) {
  const id = await reveals.channel();
  const all = guild.channels.cache;
  return (id ? all.get(id) : all.find((c) => c.isTextBased?.() && !c.isThread?.() && /franchise-owners$/i.test(c.name))) ?? null;
}

async function showPreview(interaction, reveals, team, lead = '') {
  const p = await reveals.draw(team);
  const { postedAt, postingAt } = p.owner;
  const channel = await findChannel(interaction.guild, reveals);
  const lacks = channel ? lacking(channel, interaction.guild.members.me, true) : [];
  const where = postedAt ? `Posted <t:${Math.floor(postedAt / 1000)}:R>.`
    : !channel ? 'I need a channel to post in. Pick one with `/owner-reveal channel`.'
      : lacks.length ? `I can't post in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then look at this again.`
        : postingAt ? `I started posting this <t:${Math.floor(postingAt / 1000)}:R> and can't tell if it went out. Look in <#${channel.id}>, then press the button that fits.`
          : `Only you can see this. The button posts it in <#${channel.id}> and makes ${p.owner.name} the owner. Until then nothing in Discord or the hub changes.`;
  const button = (how, label, style) => new ButtonBuilder().setCustomId(['reveal', p.team.code, p.owner.id, ...how].join(':')).setLabel(label).setStyle(style);
  const buttons = postedAt || !channel || lacks.length ? []
    : postingAt ? [button(['finish', postingAt], "It's there, finish", ButtonStyle.Success), button(['again', postingAt], "It isn't there, post again", ButtonStyle.Danger)]
      : [button([], 'Reveal now', ButtonStyle.Success)];
  try {
    return await interaction.editReply({
      content: [lead, `**${p.team.name}: ${p.owner.name}**`, where, ...bullets(p.notes)].filter(Boolean).join('\n').slice(0, 2000),
      files: p.files.map(attach),
      components: buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [],
      allowedMentions: { parse: [] },
    });
  } finally {
    p.clean();
  }
}

export async function handleOwnerReveal(interaction, { reveals, linking }) {
  const sub = interaction.options.getSubcommand();
  const team = interaction.options.getString('team');
  if (!reveals) return only(interaction, 'Graphics are off on this server.');
  try {
    if (sub === 'channel') {
      const channel = interaction.options.getChannel('channel', true);
      const lacks = lacking(channel, interaction.guild.members.me, true);
      if (lacks.length) return only(interaction, `I can't post in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then try again.`);
      await reveals.setChannel(channel.id);
      return only(interaction, `Owner reveals will post in <#${channel.id}>. Nothing posts until you press Reveal now on one.`);
    }
    if (sub === 'list') {
      const teams = Object.entries((await reveals.saved()).teams).sort(([a], [b]) => a.localeCompare(b));
      const channel = await findChannel(interaction.guild, reveals);
      return only(interaction, [`**Channel**: ${channel ? `<#${channel.id}>` : 'none yet'}`, ...teams.map(([code, r]) => `**${code}**: ${r.name}, ${r.postedAt ? `revealed <t:${Math.floor(r.postedAt / 1000)}:R>` : r.postingAt ? 'may or may not be posted, open its preview' : 'waiting'}`), ...(teams.length ? [] : ['Nobody is lined up. Start with `/owner-reveal add`.'])].join('\n'));
    }
    if (sub === 'remove') return only(interaction, `${(await reveals.remove(team)).name}'s reveal is taken off the list. Its owner stays as it is.`);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (sub === 'add') {
      const member = interaction.options.getUser('member');
      let id = interaction.options.getString('roblox_id');
      if (member) {
        const links = await linking.getLinksByDiscord(member.id);
        id = (links.find((l) => l.linkType === 'main') ?? links[0])?.robloxUserId;
        if (!id) throw new LeagueError('not_linked', `<@${member.id}> hasn't linked a Roblox account yet.`);
      }
      await reveals.lineUp({ team, robloxUserId: id, by: interaction.user.id });
      return await showPreview(interaction, reveals, team, 'Lined up.');
    }
    return await showPreview(interaction, reveals, team);
  } catch (err) {
    const words = err instanceof LeagueError ? err.message : `I couldn't draw it: ${err.message}`;
    return interaction.deferred ? interaction.editReply({ content: words, allowedMentions: { parse: [] } }) : only(interaction, words);
  }
}

export async function handleRevealButton(interaction, { reveals, league, linking, logger = console }) {
  if (!isStaff(interaction)) return only(interaction, `Only ${config.transactionRoleNames.join(' or ')} can do that.`);
  const [, code, id, how, started] = interaction.customId.split(':');
  await interaction.update({ content: how === 'finish' ? 'Finishing it.' : 'Posting it now. This takes a few seconds.', components: [] });
  const done = (content) => interaction.editReply({ content, components: [], allowedMentions: { parse: [] } });
  try {
    // The button belongs to the preview it's under. If somebody else was lined up since, that one has to be looked at first.
    const now = (await reveals.saved()).teams[code];
    if (now?.id !== id) throw new LeagueError('conflict', 'That reveal was changed since this preview. Look at it again with `/owner-reveal preview`.');
    const channel = await findChannel(interaction.guild, reveals);
    if (!channel) throw new LeagueError('not_found', 'I need a channel to post in. Pick one with `/owner-reveal channel`.');
    const notes = [];
    const post = async ([first, second], { team, owner }) => {
      const link = await linking.getLinkByRoblox(owner.id).catch(() => null);
      await channel.send({ content: `**NEW OWNER** · ${link ? `<@${link.discordUserId}>` : `**${owner.name}**`} takes over the **${team.name}**`, files: [attach(first)], allowedMentions: { parse: [] } });
      // Its own message, so Discord shows it full size. The reveal is out by now, so a problem here doesn't undo it.
      if (second) await channel.send({ files: [attach(second)] }).catch((err) => notes.push(`The team history picture didn't post: ${err.message}`));
    };
    const r = how === 'finish' ? await reveals.finish(code, Number(started)) : await reveals.reveal(code, post, { again: how === 'again' ? Number(started) : null });
    if (r.problem) notes.push(`The post is up, but I couldn't finish saving it (${r.problem}). Open \`/owner-reveal preview\` and press "It's there, finish".`);
    else {
      for (const who of new Set([r.previous, r.owner.id].filter(Boolean))) {
        const roles = await syncTeamRoles(interaction.guild, { league, linking }, { robloxUserId: who }).catch(() => ({ notes: [`I couldn't change the roles of Roblox user ${who}`], linked: true }));
        notes.push(...(roles.linked ? roles.notes : [`Roblox user ${who} hasn't linked Discord, so their roles are as they were`]));
      }
    }
    return await done([`Revealed in <#${channel.id}>.${r.problem ? '' : ` ${r.owner.name} now owns ${r.team.name}.`}`, ...bullets(notes)].join('\n'));
  } catch (err) {
    if (!(err instanceof LeagueError)) logger.error('[bot] owner reveal failed', err);
    return done(err instanceof LeagueError ? err.message : `It didn't post: ${err.message}. The owner is as it was.`);
  }
}
