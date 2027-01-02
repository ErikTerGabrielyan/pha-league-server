// The trade block in Discord: /trade-block add, remove and list, and a post for each player in the channel named
// #trade-block. Players put on the block in the hub are posted there too.
import { ActionRowBuilder, ButtonStyle, EmbedBuilder, MessageFlags, StringSelectMenuBuilder } from 'discord.js';
import fs from 'node:fs';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { whoIs } from './gm-commands.js';
import { isStaff } from './office-bot.js';
import { button, portalChannel, quiet, row } from './portal-commands.js';
import { theme } from './theme.js';

const MOST = 3; // as many as /gm trade takes on a side
const starsOf = (p) => (p.stars === null || p.stars === undefined ? 'not rated' : `${p.stars}★`);
const words = (p) => `**${p.name}** of the **${p.teamName}** is on the trade block · ${[p.position, starsOf(p)].filter(Boolean).join(' · ')}`;
const buttonsOf = (p) => [row(p.removed ? button(`block:closed:${p.id}`, p.removed).setDisabled(true) : button(`block:offer:${p.playerId}`, 'Offer a trade', ButtonStyle.Success))];

export function createTradeBlockBot({ client, block, office, linking, media, logger = console, guildId = config.discordGuildId }) {
  const fileOf = (file) => ({ attachment: file, name: 'trade-block.png' });
  const draw = (p) => media.renderPortal({ kind: 'block', team: p.team, note: p.note, background: p.background, card: p })
    .catch((err) => void logger.warn(`[trade block] no picture: ${err.message}`) ?? null);
  const messageOf = async (p) => p.messageId && (await client.channels.fetch(p.channelId)).messages.fetch(p.messageId);

  /** Puts a player's post up, or brings back the one they had earlier that day. It goes up as words if it can't be drawn. */
  async function publish(p) {
    const guild = guildId ? await client.guilds.fetch(guildId).catch(() => null) : null;
    const { channel, problem } = portalChannel(guild, 'block');
    if (problem) throw new Error(problem);
    const pic = await draw(p);
    try {
      const post = { content: words(p) + (pic || !p.note ? '' : `\n> ${p.note}`), files: pic ? [fileOf(pic)] : [], components: buttonsOf(p), allowedMentions: quiet };
      const old = await messageOf(p)?.catch?.(() => null);
      const msg = old ? await old.edit({ ...post, attachments: [] }) : await channel.send(post);
      if (!old) await block.posted(p.id, { channelId: channel.id, messageId: msg.id });
    } finally {
      if (pic) fs.rmSync(pic, { force: true });
    }
  }

  // One at a time and always from what is saved now, so on, off and on again ends up right.
  let last = Promise.resolve();
  office.events.on('block', ({ action, player }) => {
    last = last.then(async () => {
      const now = await block.byId(player.id);
      if (action === 'added' && !now.removed) return publish(now);
      if (action === 'removed' && now.removed) await (await messageOf(now))?.edit({ components: buttonsOf(now) });
    }).catch((err) => logger.warn(`[trade block] ${action} ${player.name}: ${err.message}`));
  });
  // Trades and releases by staff, and a new season, are noticed here.
  const timer = setInterval(() => block.list().catch((err) => logger.warn(`[trade block] ${err.message}`)), 10 * 60_000);
  timer.unref?.();

  async function command(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const say = (content, extra = {}) => interaction.editReply({ content, allowedMentions: quiet, ...extra });
    const sub = interaction.options.getSubcommand();
    try {
      if (sub === 'list') {
        const up = await block.list();
        if (!up.length) return await say('Nobody is on the trade block.');
        const teams = [...new Set(up.map((p) => p.teamName))].sort();
        const text = teams.map((t) => `**${t}**\n${up.filter((p) => p.teamName === t).map((p) => `${p.name} · ${[p.position, starsOf(p)].filter(Boolean).join(' · ')}${p.note ? ` · ${p.note}` : ''}`).join('\n')}`).join('\n\n');
        return await say('', { embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  TRADE BLOCK` }).setDescription(text.slice(0, 4000)).setFooter({ text: theme.footer })] });
      }
      const actor = await whoIs(interaction, linking);
      if (!actor.robloxUserId && !isStaff(interaction)) throw new LeagueError('not_linked', 'Link your Roblox account first: join the game, get your code, then use /link in Discord.');
      const who = { user: actor.robloxUserId, staff: isStaff(interaction), playerId: await idOf(interaction.options.getString('player', true)) };
      if (sub === 'remove') return await say(`**${(await block.remove(who)).name}** is off the trade block.`);
      const p = await block.add({ ...who, note: interaction.options.getString('message') });
      const { channel, problem } = portalChannel(interaction.guild, 'block');
      return await say(`**${p.name}** is on the trade block, in the game's Trades page${problem ? `. I can't post it in Discord: ${problem}. Ask league staff to fix that.` : ` and in <#${channel.id}>.`}`);
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      return say(err.message);
    }
  }
  /** A player picked from the suggestions comes as their ID. One typed by hand comes as a name. */
  async function idOf(text) {
    const all = (await office.teamsWithRosters()).teams.flatMap((t) => t.roster);
    const p = all.find((x) => String(x.robloxUserId) === text) ?? all.find((x) => x.name.toLowerCase() === text.trim().toLowerCase());
    if (!p) throw new LeagueError('not_on_team', `${text} isn't on a team.`);
    if (!p.robloxUserId) throw new LeagueError('bad_player', `${p.name} has no Roblox ID on file. Ask league staff to fix that first.`);
    return String(p.robloxUserId);
  }

  async function autocomplete(interaction) {
    const q = String(interaction.options.getFocused() ?? '').toLowerCase();
    const mine = await office.teamsManagedBy(await whoIs(interaction, linking));
    const staff = isStaff(interaction);
    const on = new Set((await block.list()).map((p) => p.playerId));
    const adding = interaction.options.getSubcommand() === 'add';
    const found = (await office.teamsWithRosters()).teams.filter((t) => staff || mine.includes(t.code))
      .flatMap((t) => t.roster.filter((p) => p.robloxUserId && p.role !== 'OWN' && on.has(String(p.robloxUserId)) !== adding).map((p) => ({ name: `${p.name} · ${t.code} · ${starsOf(p)}`, value: String(p.robloxUserId) })));
    return interaction.respond(found.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25));
  }

  // ---------------------------------------------------------------- Offer a trade: pick who you'd send, then send it
  async function buttons(interaction) {
    const [, what, playerId, code, ids] = interaction.customId.split(':');
    const first = what === 'offer';
    const say = (content, components = []) => (first ? interaction.reply({ content, components, flags: MessageFlags.Ephemeral, allowedMentions: quiet }) : interaction.update({ content, components, allowedMentions: quiet }));
    try {
      const actor = await whoIs(interaction, linking);
      const p = (await block.list()).find((x) => x.playerId === playerId);
      if (!p) throw new LeagueError('no_offer', 'That player is no longer on the trade block.');
      const mine = await office.teamsManagedBy(actor);
      if (!mine.length) throw new LeagueError('forbidden', "Only a team's owner, head coach or assistant coach can offer a trade.");
      const { teams } = await office.teamsWithRosters();
      const nameOf = (c) => teams.find((t) => t.code === c)?.name ?? c;
      const others = mine.filter((c) => c !== p.team);
      if (!others.length) throw new LeagueError('bad_trade', `${p.name} is on your own team. Use /trade-block remove to take them off.`);
      if (first && others.length > 1) return await say(`Which team wants **${p.name}**?`, [row(...others.slice(0, 5).map((c) => button(`block:team:${playerId}:${c}`, nameOf(c))))]);
      const team = first ? others[0] : code;
      if (!others.includes(team)) throw new LeagueError('forbidden', "You don't run that team.");
      const roster = (teams.find((t) => t.code === team)?.roster ?? []).filter((x) => x.robloxUserId && x.role !== 'OWN').slice(0, 25);
      if (!roster.length) throw new LeagueError('bad_trade', 'You have nobody to trade yet.');
      if (first || what === 'team') {
        const menu = new StringSelectMenuBuilder().setCustomId(`block:pick:${playerId}:${team}`).setPlaceholder('Who would you send?').setMinValues(1).setMaxValues(Math.min(MOST, roster.length))
          .addOptions(roster.map((x) => ({ label: x.name.slice(0, 100), description: starsOf(x), value: String(x.robloxUserId) })));
        return await say(`**${p.name}** (${starsOf(p)}) from the **${p.teamName}**. Who would the **${nameOf(team)}** send?`, [new ActionRowBuilder().addComponents(menu)]);
      }
      const give = what === 'pick' ? interaction.values : String(ids).split(',');
      const names = give.map((id) => roster.find((x) => String(x.robloxUserId) === id)).filter(Boolean).map((x) => `**${x.name}** (${starsOf(x)})`);
      if (what === 'pick') return await say(`Offer ${names.join(', ')} for **${p.name}** (${starsOf(p)})?`, [row(button(`block:send:${playerId}:${team}:${give.join(',')}`, 'Send offer', ButtonStyle.Success), button(`block:team:${playerId}:${team}`, 'Pick again'))]);
      if (what === 'send') {
        await office.offerTrade({ team, toTeam: p.team, give, get: [playerId], actor });
        return await say(`Trade offer sent to the **${p.teamName}**: ${names.join(', ')} for **${p.name}**.`);
      }
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      return say(err.message);
    }
  }

  return { command, buttons, autocomplete, stop: () => clearInterval(timer), settled: () => last };
}
