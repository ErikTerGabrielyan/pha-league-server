// /sign, /release, /trade and /roster. Every move writes a transaction and updates the roster,
// so it shows up on the website's team pages, free agents list and moves feed right away.
import { EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { theme, robloxHeadshot, profileUrl } from './theme.js';
import { moveOf, postMove, tradeMoves } from './move-bars.js';

const hex = (c, fallback = theme.accent) => {
  const v = Number.parseInt(String(c ?? '').replace('#', ''), 16);
  return Number.isFinite(v) ? v : fallback;
};
const starText = (s) => (s === null || s === undefined ? '–' : `${s}★`);
const ROLE_LABEL = { P: 'Player', HC: 'Head coach', AHC: 'Assistant coach' };

function canTransact(interaction) {
  const m = interaction.member;
  if (!m) return false;
  if (m.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  return m.roles?.cache?.some((r) => config.transactionRoleNames.includes(r.name)) ?? false;
}

function denied(interaction) {
  return interaction.reply({
    content: `Only ${config.transactionRoleNames.join(' or ')} can make roster moves.`,
    flags: MessageFlags.Ephemeral,
  });
}

function errorReply(interaction, err) {
  const embed = new EmbedBuilder()
    .setColor(err.code === 'over_cap' ? theme.warning : theme.danger)
    .setAuthor({ name: `${theme.brand}  ·  LEAGUE OFFICE` })
    .setDescription(err.message);
  return interaction.editReply({ embeds: [embed] });
}

// Give/take the team role and the Free Agent role, when the player is linked and in this server.
async function syncRoles(interaction, linking, who, { addTeam, removeTeam }) {
  const notes = [];
  if (!interaction.guild || !who) return notes;
  const link = who.robloxUserId ? await linking.getLinkByRoblox(who.robloxUserId) : await linking.getLinkByUsername(who.name);
  if (!link) return notes;
  let member;
  try {
    member = await interaction.guild.members.fetch(link.discordUserId);
  } catch {
    return notes;
  }
  const byName = (name) => interaction.guild.roles.cache.find((r) => r.name === name);
  const fa = byName(config.freeAgentRoleName);
  const signed = config.signedRoleName ? byName(config.signedRoleName) : null;
  const ops = [];
  if (addTeam) {
    const r = byName(addTeam);
    if (r) ops.push(['add', r]);
    else notes.push(`No "${addTeam}" role in this server yet`);
    if (fa) ops.push(['remove', fa]);
    if (signed) ops.push(['add', signed]);
  }
  if (removeTeam) {
    const r = byName(removeTeam);
    if (r) ops.push(['remove', r]);
    if (fa && !addTeam) ops.push(['add', fa]);
    if (signed && !addTeam) ops.push(['remove', signed]);
  }
  for (const [op, role] of ops) {
    try {
      if (op === 'add') await member.roles.add(role, `${config.leagueShort} roster move`);
      else await member.roles.remove(role, `${config.leagueShort} roster move`);
    } catch {
      notes.push(`Couldn't update the "${role.name}" role (move the bot's role above it)`);
    }
  }
  return notes;
}

async function resolvePlayer(interaction, linking) {
  const member = interaction.options.getUser('member');
  const roblox = interaction.options.getString('roblox');
  if (member) {
    const links = await linking.getLinksByDiscord(member.id);
    if (links.length === 0) throw new LeagueError('not_linked', `<@${member.id}> hasn't linked a Roblox account yet. Use the roblox option instead.`);
    return { name: links[0].robloxUsername, robloxUserId: links[0].robloxUserId };
  }
  if (roblox) {
    const name = roblox.trim();
    // Pick up the Roblox ID if this username is linked, so roles can follow the move.
    const link = await linking.getLinkByUsername(name);
    return { name: link?.robloxUsername ?? name, robloxUserId: link?.robloxUserId ?? null };
  }
  throw new LeagueError('bad_player', 'Pick a Discord member or type a Roblox username.');
}

async function handleSign(interaction, { linking, league, media, settings }) {
  if (!canTransact(interaction)) return denied(interaction);
  await interaction.deferReply();
  try {
    const p = await resolvePlayer(interaction, linking);
    const result = await league.sign({
      player: p.name,
      robloxUserId: p.robloxUserId,
      team: interaction.options.getString('team', true),
      stars: interaction.options.getNumber('stars'),
      role: interaction.options.getString('role') ?? 'P',
      release: [interaction.options.getString('release')].filter(Boolean),
      override: interaction.options.getBoolean('override_cap') ?? false,
      by: `discord:${interaction.user.id}`,
    });
    const { transaction: tx, team } = result;
    const [headshot, notes] = await Promise.all([
      p.robloxUserId ? robloxHeadshot(p.robloxUserId) : null,
      syncRoles(interaction, linking, p, { addTeam: team.name }),
    ]);
    for (const r of result.released) notes.push(...(await syncRoles(interaction, linking, { robloxUserId: r.robloxUserId, name: r.transaction.player }, { removeTeam: team.name })));
    const embed = new EmbedBuilder()
      .setColor(hex(team.primary))
      .setAuthor({ name: `${theme.brand}  ·  ${tx.type === 'HIRE' ? 'HIRING' : 'SIGNING'}` })
      .setTitle(`${team.name} ${tx.type === 'HIRE' ? 'hire' : 'sign'} ${p.name}`)
      .setDescription(tx.note)
      .addFields(
        { name: 'Role', value: ROLE_LABEL[tx.role] ?? tx.role, inline: true },
        { name: 'Rating', value: starText(result.stars), inline: true },
        { name: 'Cap', value: `${result.capUsed} / ${result.cap}★`, inline: true }
      )
      .setFooter({ text: `Season ${result.season} · ${theme.footer}` })
      .setTimestamp();
    if (result.released.length) embed.addFields({ name: 'Released to make room', value: result.released.map((r) => r.transaction.player).join('\n') });
    if (p.robloxUserId) embed.setURL(profileUrl(p.robloxUserId));
    if (headshot) embed.setThumbnail(headshot);
    if (notes.length) embed.addFields({ name: 'Heads up', value: notes.map((x) => `• ${x}`).join('\n') });
    await interaction.editReply({ embeds: [embed] });
    await postMove(interaction.client, embed, [...result.released.map((r) => moveOf(r.transaction, team, r.robloxUserId)), moveOf(tx, team, p.robloxUserId)], { media, settings });
  } catch (err) {
    if (err instanceof LeagueError) return errorReply(interaction, err);
    throw err;
  }
}

async function handleRelease(interaction, { linking, league, media, settings }) {
  if (!canTransact(interaction)) return denied(interaction);
  await interaction.deferReply();
  try {
    const player = interaction.options.getString('player', true);
    const result = await league.release({ player, by: `discord:${interaction.user.id}` });
    const { transaction: tx, team } = result;
    const notes = await syncRoles(interaction, linking, { robloxUserId: result.robloxUserId, name: tx.player }, { removeTeam: team.name });
    const embed = new EmbedBuilder()
      .setColor(hex(team.primary, theme.muted))
      .setAuthor({ name: `${theme.brand}  ·  ${tx.type === 'FIRE' ? 'COACHING CHANGE' : 'RELEASE'}` })
      .setTitle(`${team.name} ${tx.type === 'FIRE' ? 'part ways with' : 'release'} ${tx.player}`)
      .setDescription(tx.note)
      .setFooter({ text: `Season ${result.season} · ${theme.footer}` })
      .setTimestamp();
    if (notes.length) embed.addFields({ name: 'Heads up', value: notes.map((x) => `• ${x}`).join('\n') });
    await interaction.editReply({ embeds: [embed] });
    await postMove(interaction.client, embed, [moveOf(tx, team, result.robloxUserId)], { media, settings });
  } catch (err) {
    if (err instanceof LeagueError) return errorReply(interaction, err);
    throw err;
  }
}

async function handleTrade(interaction, { linking, league, media, settings }) {
  if (!canTransact(interaction)) return denied(interaction);
  await interaction.deferReply();
  try {
    const a = interaction.options.getString('player', true);
    const b = interaction.options.getString('for_player');
    const toTeam = interaction.options.getString('to_team');
    const { number: season } = await league.currentSeason();
    let moves;
    if (b) {
      const sa = await league.findActive(season, a);
      const sb = await league.findActive(season, b);
      if (!sa) throw new LeagueError('not_on_team', `${a} isn't on a team this season.`);
      if (!sb) throw new LeagueError('not_on_team', `${b} isn't on a team this season.`);
      moves = [
        { player: a, to: sb.team },
        { player: b, to: sa.team },
      ];
    } else if (toTeam) {
      moves = [{ player: a, to: toTeam }];
    } else {
      throw new LeagueError('bad_trade', 'Pick for_player (a swap) or to_team (a move).');
    }
    const result = await league.trade({ moves, override: interaction.options.getBoolean('override_cap') ?? false, by: `discord:${interaction.user.id}` });
    const notes = [];
    const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
    for (const m of result.moved) {
      notes.push(...(await syncRoles(interaction, linking, { robloxUserId: m.robloxUserId, name: m.player }, { addTeam: teams[m.to]?.name, removeTeam: teams[m.from]?.name })));
    }
    const first = teams[result.moved[0].to];
    const embed = new EmbedBuilder()
      .setColor(hex(first?.primary))
      .setAuthor({ name: `${theme.brand}  ·  TRADE` })
      .setTitle('Trade completed')
      .setDescription(result.transactions.map((t) => `**${t.to_team}** get ${t.player} from **${t.from_team}**`).join('\n'))
      .addFields(Object.entries(result.capAfter).map(([code, v]) => ({ name: `${code} cap`, value: `${v} / ${result.cap}★`, inline: true })))
      .setFooter({ text: `Season ${result.season} · ${theme.footer}` })
      .setTimestamp();
    if (notes.length) embed.addFields({ name: 'Heads up', value: [...new Set(notes)].map((x) => `• ${x}`).join('\n') });
    await interaction.editReply({ embeds: [embed] });
    await postMove(interaction.client, embed, tradeMoves(result.moved, teams), { media, settings });
  } catch (err) {
    if (err instanceof LeagueError) return errorReply(interaction, err);
    throw err;
  }
}

async function handleRoster(interaction, { league }) {
  try {
    const { team, season, cap, used, roster } = await league.teamSummary(interaction.options.getString('team', true));
    const lines = roster.map((r) => `${r.role === 'P' ? '' : `\`${r.role}\` `}**${r.name}**  ${starText(r.stars)}`);
    const pct = Math.min(1, used / cap);
    const bar = '▰'.repeat(Math.round(pct * 12)) + '▱'.repeat(12 - Math.round(pct * 12));
    const embed = new EmbedBuilder()
      .setColor(hex(team.primary))
      .setAuthor({ name: `${theme.brand}  ·  SEASON ${season} ROSTER` })
      .setTitle(team.name)
      .setDescription(lines.length ? lines.join('\n') : '_No one on the roster yet._')
      .addFields({ name: 'Star cap', value: `${bar}  ${used} / ${cap}★` })
      .setFooter({ text: theme.footer });
    return interaction.reply({ embeds: [embed] });
  } catch (err) {
    if (err instanceof LeagueError) return interaction.reply({ content: err.message, flags: MessageFlags.Ephemeral });
    throw err;
  }
}

async function autocomplete(interaction, { league }) {
  const focused = interaction.options.getFocused(true);
  const q = String(focused.value ?? '').toLowerCase();
  let choices = [];
  if (['team', 'to_team', 'home', 'away'].includes(focused.name)) {
    choices = (await league.listTeams())
      .filter((t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().startsWith(q))
      .map((t) => ({ name: `${t.name} (${t.code})`, value: t.code }));
  } else if (['player', 'for_player', 'release'].includes(focused.name)) {
    const { number: season } = await league.currentSeason();
    choices = (await league.activeRoster(season))
      .filter((r) => r.name.toLowerCase().includes(q) && (focused.name !== 'release' || (r.role !== 'OWN' && [null, r.team].includes(interaction.options.getString('team')))))
      .map((r) => ({ name: `${r.name} · ${r.team} · ${starText(r.stars)}`, value: r.name }));
  }
  await interaction.respond(choices.slice(0, 25));
}

export const leagueHandlers = {
  sign: handleSign,
  release: handleRelease,
  trade: handleTrade,
  roster: handleRoster,
};
export { autocomplete as leagueAutocomplete };
