// /gm: what a team's owner and coaches can do from Discord. Same rules and same offers as the Front Office place,
// so an offer made here can be answered there and the other way round.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, StringSelectMenuBuilder } from 'discord.js';
import { claimText } from '../free-agency.js';
import { LeagueError } from '../league.js';
import { theme } from './theme.js';
import { startTrade, tradeStep } from './gm-pickers.js';
import { handleGmLogo, handleLogoButton } from './logo-commands.js';
import { NO_ROOM, isStaff, offerButtons, offerSummary, wearText } from './office-bot.js';

const starText = (s) => (s === null || s === undefined ? 'not rated' : `${s}★`);
const MAX_LISTED = 5; // Discord allows five rows of buttons

export async function whoIs(interaction, linking) {
  const links = await linking.getLinksByDiscord(interaction.user.id);
  const main = links.find((l) => l.linkType === 'main') ?? links[0];
  return { robloxUserId: main?.robloxUserId ?? null, discordUserId: interaction.user.id };
}

export async function myTeam(interaction, office, actor) {
  const mine = await office.teamsManagedBy(actor);
  const asked = interaction.options.getString('my_team');
  if (asked) {
    if (!mine.includes(asked.toUpperCase())) throw new LeagueError('forbidden', "You don't run that team.");
    return asked.toUpperCase();
  }
  if (!mine.length) throw new LeagueError('forbidden', actor.robloxUserId ? "You don't run a team. League staff set owners with /team-owner." : 'Link your Roblox account first: join the game, get your code, then use /link in Discord.');
  if (mine.length > 1) throw new LeagueError('bad_request', `You run ${mine.join(' and ')}. Fill in my_team to say which one this is for.`);
  return mine[0];
}

/** Roblox user ID of a rostered player picked by name. */
async function rosterId(league, name) {
  const { number: season } = await league.currentSeason();
  const spot = await league.findActive(season, name);
  if (!spot) throw new LeagueError('not_on_team', `${name} isn't on a team.`);
  if (!spot.roblox_user_id) throw new LeagueError('bad_player', `${spot.player_name} has no Roblox ID on file. Ask league staff to make this move.`);
  return { id: spot.roblox_user_id, name: spot.player_name, team: spot.team };
}

const signed = (o) => `Offer sent to **${o.name}**. They have 3 days to answer.${o.releaseNames ? ` **${o.releaseNames.join('** and **')}** will only be released if they sign.` : ''}`;
/**
 * Offer a contract. Over the star cap it asks who to release first, and the menu sends the offer (gm:drop).
 * Returns what to say, for /gm sign and for the Transfer Portal's button, in a server or in a DM.
 */
export async function offerOrAsk(office, { team, robloxUserId, role = 'P', actor }) {
  try {
    return { content: signed(await office.offerSign({ team, robloxUserId, role, actor })), components: [] };
  } catch (err) {
    if (!(err instanceof LeagueError) || err.code !== 'over_cap') throw err;
    const roster = ((await office.teamsWithRosters()).teams.find((t) => t.code === team)?.roster ?? []).filter((r) => r.robloxUserId && r.role !== 'OWN' && r.stars).slice(0, 25);
    if (!roster.length) throw err;
    const menu = new StringSelectMenuBuilder().setCustomId(`gm:drop:${robloxUserId}:${team}:${role}`).setPlaceholder('Who would you release?').setMinValues(1).setMaxValues(Math.min(5, roster.length))
      .addOptions(roster.map((r) => ({ label: r.name.slice(0, 100), description: `${r.stars}★`, value: String(r.robloxUserId) })));
    return { content: `${err.message}
Picking somebody sends the offer. They're only released if the player signs.`, components: [new ActionRowBuilder().addComponents(menu)] };
  }
}

export async function handleGm(interaction, { office, league, linking, logos = null }) {
  const sub = interaction.options.getSubcommand();
  const opt = (n) => interaction.options.getString(n);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (content, extra = {}) => interaction.editReply({ content, allowedMentions: { parse: [] }, ...extra });
  try {
    const actor = await whoIs(interaction, linking);
    const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));

    if (sub === 'offers') {
      const staff = isStaff(interaction);
      const all = (await office.offersFor({ ...actor, staff })).filter((o) => o.canAnswer || o.canWithdraw);
      if (!all.length) return say('Nothing is waiting for you.');
      const shown = all.slice(0, MAX_LISTED);
      const embed = new EmbedBuilder()
        .setColor(theme.accent)
        .setAuthor({ name: `${theme.brand}  ·  OFFERS` })
        .setDescription(shown.map((o, i) => `**${i + 1}.** ${offerSummary(o, teams)}${o.releaseNames && o.canWithdraw ? ` Releases ${o.releaseNames.join(' and ')} if they sign.` : ''}${o.held ? `\n⏸️ On hold. ${NO_ROOM}` : ''}\nExpires <t:${Math.floor(o.expiresAt / 1000)}:R>`).join('\n\n'))
        .setFooter({ text: all.length > shown.length ? `Showing ${shown.length} of ${all.length}` : theme.footer });
      const rows = shown.map((o, i) => (o.canAnswer && !(o.canWithdraw && o.kind !== 'brand') ? offerButtons(o.id, `${i + 1}. `, o.kind) : withdrawButton(o.id, `${i + 1}. `)));
      // Staff answer a logo with the picture in front of them.
      const files = [];
      for (const [i, o] of shown.entries()) {
        const p = o.picture && (await logos?.picture(o.picture));
        if (p) files.push({ attachment: p.image, name: `offer-${i + 1}.png` });
      }
      return say('', { embeds: [embed], components: rows, files });
    }

    const team = await myTeam(interaction, office, actor);
    if (sub === 'sign') {
      const member = interaction.options.getUser('member');
      const typed = opt('player');
      let id;
      if (typed) {
        // Picked from the list it's an ID. Typed by hand it's a name.
        const free = (await office.freeAgents({ viewer: actor.robloxUserId })).find((f) => f.robloxUserId === typed || f.name.toLowerCase() === typed.trim().toLowerCase());
        if (!free) throw new LeagueError('bad_player', `${typed} isn't a free agent with a linked Discord account.`);
        id = free.robloxUserId;
      } else if (member) {
        const links = await linking.getLinksByDiscord(member.id);
        id = (links.find((l) => l.linkType === 'main') ?? links[0])?.robloxUserId;
        if (!id) throw new LeagueError('not_linked', `<@${member.id}> hasn't linked a Roblox account yet.`);
      } else throw new LeagueError('bad_player', 'Pick a free agent in the player box, or a Discord member.');
      const { content, components } = await offerOrAsk(office, { team, robloxUserId: id, role: opt('role') ?? 'P', actor });
      return say(content, { components });
    }
    if (sub === 'claim') {
      return say(claimText(await office.freeAgency.claim({ team, player: opt('player'), choice: interaction.options.getInteger('choice'), release: opt('release'), actor })));
    }
    if (sub === 'claims') return say('', await claimList(office, team, actor));
    if (sub === 'trade') {
      const pick = async (names) => Promise.all(names.map(opt).filter(Boolean).map((n) => rosterId(league, n)));
      const give = await pick(['give', 'give2', 'give3']);
      const get = await pick(['get', 'get2', 'get3']);
      const others = [...new Set(get.map((p) => p.team))];
      if (others.length > 1) throw new LeagueError('bad_trade', 'You can only trade with one team at a time.');
      const toTeam = opt('team') ?? others[0];
      if (!toTeam) throw new LeagueError('bad_trade', 'Pick the team you want to trade with in the team box, and menus open to choose the players.');
      if (!give.length && !get.length) {
        const { content, components } = await startTrade(office, { team, toTeam: (await league.getTeam(toTeam)).code });
        return say(content, { components });
      }
      const o = await office.offerTrade({ team, toTeam, give: give.map((p) => p.id), get: get.map((p) => p.id), actor });
      return say(`Trade offer sent. ${offerSummary(o, teams)}`);
    }
    if (sub === 'game') {
      const o = await office.offerGame({ team, toTeam: opt('opponent'), at: opt('when'), venue: opt('venue'), actor });
      return say(`Request sent. ${offerSummary(o, teams)}`);
    }
    if (sub === 'move') {
      const o = await office.offerMove({ gameId: opt('game'), at: opt('when'), postpone: !opt('when'), team, actor });
      return say(`Request sent. ${offerSummary(o, teams)}`);
    }
    if (sub === 'jersey') return say(await wearText(league, await office.chooseJersey({ id: opt('game'), team, jersey: opt('jersey'), actor })));
    if (sub === 'logo') return await handleGmLogo(interaction, { logos, team, league, actor });
    if (sub === 'team') {
      const o = await office.offerBrand({ team, name: opt('name'), primary: opt('color'), secondary: opt('color2'), logo: opt('logo'), actor });
      return say(`Sent to league staff. ${offerSummary(o, teams)} It changes once they approve it.`);
    }
    if (sub === 'release') {
      const p = await rosterId(league, opt('player'));
      if (p.team !== team) throw new LeagueError('forbidden', `${p.name} isn't on your team.`);
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`gm:release:${p.id}`).setLabel(`Release ${p.name}`).setStyle(ButtonStyle.Danger));
      return say(`Release **${p.name}** from ${teams[team]?.name ?? team}? This happens right away.`, { components: [row] });
    }
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return say(err.message);
  }
}

/** A team's waiver claims, with a button to take each one back. */
async function claimList(office, team, actor) {
  const list = (await office.freeAgency.claims(team, actor)).slice(0, 25);
  if (!list.length) return { content: 'You have no claims in. When waivers are open, use `/gm claim`.', embeds: [], components: [] };
  const embed = new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  YOUR CLAIMS` }).setFooter({ text: 'Only your team sees this' })
    .setDescription(list.map((c) => `**${c.choice}.** ${c.name} · ${starText(c.stars)} · ${c.position}${c.release ? ` · releases ${c.release} if you need the room` : ''} · settled <t:${Math.floor(c.closesAt / 1000)}:R>`).join('\n'));
  const rows = [];
  for (let i = 0; i < list.length; i += 5) rows.push(new ActionRowBuilder().addComponents(list.slice(i, i + 5).map((c) => new ButtonBuilder().setCustomId(`gm:unclaim:${c.id}:${team}`).setLabel(`Take back ${c.choice}`).setStyle(ButtonStyle.Secondary))));
  return { content: '', embeds: [embed], components: rows };
}

function withdrawButton(id, prefix = '') {
  return new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`gm:withdraw:${id}`).setLabel(`${prefix}Withdraw`).setStyle(ButtonStyle.Secondary));
}

/** The Release and Withdraw buttons, and the menu of who to release for a signing. Checks again who is pressing and whether it is still allowed. */
export async function handleGmButton(interaction, { office, linking, logos = null }) {
  const [, what, id, team, role] = interaction.customId.split(':');
  try {
    const actor = await whoIs(interaction, linking);
    if (what === 'logo') return await handleLogoButton(interaction, { logos, actor });
    if (what === 'release') {
      const r = await office.releasePlayer({ robloxUserId: id, actor });
      return interaction.update({ content: `**${r.transaction.player}** was released.`, components: [], embeds: [] });
    }
    if (what === 'unclaim') {
      await office.freeAgency.unclaim({ team, player: id, actor });
      return interaction.update(await claimList(office, team, actor));
    }
    if (what === 'drop') return interaction.update({ content: signed(await office.offerSign({ team, robloxUserId: id, role, release: interaction.values, actor })), components: [], allowedMentions: { parse: [] } });
    if (['trade', 'give', 'get', 'tsend'].includes(what)) return interaction.update({ ...(await tradeStep(office, interaction, actor)), allowedMentions: { parse: [] } });
    await office.withdrawOffer({ id, actor });
    return interaction.update({ content: 'Offer withdrawn.', components: [], embeds: [] });
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.reply({ content: err.message, flags: MessageFlags.Ephemeral });
  }
}

/** Suggestions while typing in /gm and for the game in /schedule. */
export async function gmAutocomplete(interaction, { office, league, linking }) {
  const focused = interaction.options.getFocused(true);
  const q = String(focused.value ?? '').toLowerCase();
  const inGm = ['gm', 'lfp'].includes(interaction.commandName);
  const mine = inGm ? await office.teamsManagedBy(await whoIs(interaction, linking)) : [];
  const teams = await league.listTeams();
  let choices = [];
  if (focused.name === 'my_team') choices = teams.filter((t) => mine.includes(t.code)).map((t) => ({ name: t.name, value: t.code }));
  else if (['team', 'opponent'].includes(focused.name)) {
    choices = teams.filter((t) => !mine.includes(t.code) || mine.length > 1).map((t) => ({ name: t.name, value: t.code }));
  } else if (focused.name === 'game') {
    const name = (c) => teams.find((t) => t.code === c)?.name ?? c;
    const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    choices = (await office.upcoming({ limit: 1000, includeLive: false, also: inGm ? ['postponed'] : isStaff(interaction) ? ['postponed', 'planned'] : [] }))
      .filter((g) => interaction.options.getSubcommand(false) !== 'jersey' || g.primetime)
      .filter((g) => !inGm || mine.includes(g.home) || mine.includes(g.away))
      .map((g) => ({ name: `${name(g.away)} @ ${name(g.home)} · ${g.status === 'postponed' ? 'postponed' : `${g.startsAt ? when.format(g.startsAt) : 'no time'} ET`}${g.primetime ? ' · primetime' : ''}${g.status === 'planned' ? ' · not released' : ''}`.slice(0, 100), value: g.id }));
  } else if (focused.name === 'player' && interaction.commandName === 'gm' && interaction.options.getSubcommand() === 'sign') {
    const { number: season } = await league.currentSeason();
    const found = (await office.freeAgents({ viewer: (await whoIs(interaction, linking)).robloxUserId })).filter((f) => f.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 25);
    choices = await Promise.all(found.map(async (f) => ({ name: `${f.name} · ${starText(await league.lastStars(season, f.name))}`, value: f.robloxUserId })));
  } else if (focused.name === 'player' && interaction.commandName === 'gm' && interaction.options.getSubcommand() === 'claim') {
    choices = (await office.freeAgency.status()).players.filter((p) => p.closesAt).map((p) => ({ name: `${p.name} · ${starText(p.stars)} · ${p.position}`, value: p.id }));
  } else {
    const { number: season } = await league.currentSeason();
    const own = /^give|^player$|^release$/.test(focused.name);
    choices = (await league.activeRoster(season))
      .filter((r) => mine.includes(r.team) === own && r.role !== 'OWN')
      .map((r) => ({ name: `${r.name} · ${r.team}${r.stars === null ? '' : ` · ${r.stars}★`}`, value: r.name }));
  }
  await interaction.respond(choices.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25));
}
