// /signups: staff open, close, read and tidy the season signups players send from the Front Office game.
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, escapeMarkdown } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { createNameResolver } from '../roblox.js';
import { OWNED, oldNamesOf } from '../signups.js';
import { isStaff } from './office-bot.js';
import { profileUrl, theme } from './theme.js';

const playsAs = (r) => `${r.position}${r.backup ? ` (backup: ${r.backup})` : ''}`;

/** /signups owners: everyone who applied to own a team, or one application in full. */
async function owners({ signups, league, db, rows, season, player }) {
  const all = await signups.applications();
  const teams = Object.fromEntries((await league.listTeams(undefined, { all: true })).map((t) => [t.code, t.name]));
  const team = (c) => teams[c] ?? c;
  if (player) {
    const a = all.find((x) => x.name.toLowerCase() === player);
    if (!a) return `${escapeMarkdown(player)} hasn't applied to own a team in ${escapeMarkdown(season)}.`;
    const signup = rows.find((r) => r.roblox_user_id === a.id);
    const link = await db('account_links').where({ roblox_user_id: a.id }).first();
    const old = oldNamesOf(signup);
    const e = new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  OWNER APPLICATION` }).setTitle(a.name).setURL(profileUrl(a.id)).setFooter({ text: season }).setTimestamp(a.at)
      .setDescription([link && `<@${link.discord_user_id}>`, signup && `${playsAs(signup)}, ${signup.experience === 'New' ? 'rookie' : 'has played before'}`, old.length && `Old names: ${old.map(escapeMarkdown).join(', ')}`].filter(Boolean).join('\n') || null)
      .addFields(
        { name: 'Teams', value: a.picks.map((c, i) => `${i + 1}. ${escapeMarkdown(team(c))}`).join('\n') },
        { name: 'Owned before', value: `${OWNED[a.owned]}${a.where ? `: ${escapeMarkdown(a.where)}` : ''}` },
        { name: 'Why them', value: escapeMarkdown(a.why) },
        ...(a.roster ? [{ name: 'Who they want on their team', value: escapeMarkdown(a.roster) }] : [])
      );
    return { embeds: [e] };
  }
  if (!all.length) return `Nobody has applied to own a team in ${escapeMarkdown(season)} yet.`;
  const head = `**${escapeMarkdown(season)}**: ${all.length} owner application${all.length === 1 ? '' : 's'}. Read one in full with \`/signups owners player:\`.`;
  const list = all.map((a) => `**[${escapeMarkdown(a.name)}](<${profileUrl(a.id)}>)** · ${a.picks.join(', ')} · owned before: ${OWNED[a.owned].toLowerCase()}`).join('\n');
  const text = all.map((a) => [`${a.name}  ${profileUrl(a.id)}`, `Teams: ${a.picks.map(team).join(', ')}`, `Owned before: ${OWNED[a.owned]}${a.where ? `: ${a.where}` : ''}`, `Why: ${a.why}`, a.roster && `Wants on the team: ${a.roster}`].filter(Boolean).join('\n')).join('\n\n');
  return { content: head.length + list.length < 1900 ? `${head}\n${list}` : head, files: [new AttachmentBuilder(Buffer.from(text), { name: 'owner-applications.txt' })] };
}

/** /signups add: for a player whose Roblox account can't link Discord. Only their Roblox account is used. */
async function addPlayer(interaction, { signups, db, resolveNames }) {
  const typed = interaction.options.getString('player', true).trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,20}$/.test(typed)) return 'Type a Roblox username, 3 to 20 letters, numbers or underscores.';
  const found = (await resolveNames([typed])).get(typed.toLowerCase());
  if (found === undefined) return "Roblox isn't answering right now, so I couldn't check that name. Try again in a minute.";
  if (!found) return `There's no Roblox account called ${escapeMarkdown(typed)}. Check the spelling.`;
  try {
    const { season } = await signups.add({
      user: found.id, name: found.name, position: interaction.options.getString('position', true), backup: interaction.options.getString('backup') ?? undefined,
      experience: interaction.options.getBoolean('played_before') ? 'Veteran' : 'New',
    }, { byStaff: true });
    const linked = await db('account_links').where({ roblox_user_id: found.id }).first();
    return `**[${escapeMarkdown(found.name)}](<${profileUrl(found.id)}>)** is signed up for ${escapeMarkdown(season)} and can be drafted.${linked ? '' : "\nThey have no Discord linked, so I can't message them or give them roles, and teams can't send them contract offers. If nobody drafts them, use `/sign` with their Roblox username. Don't ask them to join Discord if Roblox won't let their account link it."}`;
  } catch (err) {
    if (err instanceof LeagueError) return err.message;
    throw err;
  }
}

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const both = (s, a) => [s && many(s, 'signup'), a && many(a, 'owner application')].filter(Boolean).join(' and ');

/** /signups clear: says what would go, with a button for each choice. Nothing is cleared yet. */
async function askClear({ signups, settings, league }) {
  const c = await signups.clearable();
  const agency = await settings.get(`free_agency:${(await league.currentSeason()).number}`); // written once staff release free agents after the draft
  const name = escapeMarkdown(c.season);
  if (!c.signups && !c.applications) return { content: `There's nothing to clear. Nobody is signed up for ${name}.`, components: [] };
  const button = (what, label) => new ButtonBuilder().setCustomId(`signups:clear:${what}:${c.signups}:${c.applications}:${c.season}`).setLabel(label).setStyle(ButtonStyle.Danger);
  const buttons = [
    c.signups && button('signups', c.applications ? 'Clear signups only' : 'Clear signups'),
    c.signups && c.applications && button('all', 'Clear signups and applications'),
    !c.signups && button('owners', 'Clear applications'),
    new ButtonBuilder().setCustomId('signups:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  ].filter(Boolean);
  return {
    content: [
      `**Clear the ${name} list?** It has ${both(c.signups, c.applications)}.`,
      'Everyone you clear has to sign up again. Star votes, rosters and linked accounts stay. You can put the list back with `/signups undo-clear`.',
      c.signups && agency && agency.open !== false && 'Free agency is open. Clearing signups also takes everyone who signed up after the draft off waivers.',
      c.open && `Signups are open, so people can sign up again right away. To stop that, run \`/signups close\` first.`,
    ].filter(Boolean).join('\n'),
    components: [new ActionRowBuilder().addComponents(buttons)],
  };
}

export async function handleSignupsButton(interaction, { signups, settings, league }) {
  if (!isStaff(interaction)) return interaction.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can use /signups.`, flags: MessageFlags.Ephemeral });
  const [, action, what, s, a, ...season] = interaction.customId.split(':');
  if (action !== 'clear') return interaction.update({ content: 'Nothing was cleared.', components: [] });
  await interaction.deferUpdate();
  const show = (m) => interaction.editReply({ components: [], allowedMentions: { parse: [] }, ...m });
  try {
    const r = await signups.clear({ what, seen: { season: season.join(':'), signups: Number(s), applications: Number(a) }, by: `discord:${interaction.user.id}` });
    const empty = r.signups && (await settings.draftPool()) === 'signups';
    return show({ content: `Cleared ${both(r.signups, r.applications)} for **${escapeMarkdown(r.season)}**. To put them back, use \`/signups undo-clear\`.${empty ? '\nOnly players who signed up can be drafted, so nobody can be until people sign up again. `/draft-pool` changes that.' : ''}` });
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    if (err.code !== 'changed') return show({ content: err.message });
    const again = await askClear({ signups, settings, league });
    return show({ ...again, content: `${err.message}\n\n${again.content}` });
  }
}

export async function handleSignups(interaction, { signups, settings, league, db, resolveNames = createNameResolver(db, config.robloxLookup ? {} : { fetchImpl: null }) }) {
  const say = (m) => interaction.reply({ ...(typeof m === 'string' ? { content: m } : m), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return say(`Only ${config.transactionRoleNames.join(' or ')} can use /signups.`);
  const sub = interaction.options.getSubcommand();
  if (sub === 'open') {
    const { season } = await signups.setOpen(true, interaction.options.getString('season'));
    return say(`Signups for **${escapeMarkdown(season)}** are open in the Front Office game.`);
  }
  if (sub === 'close') {
    const { season } = await signups.setOpen(false);
    const count = (await signups.rows(season)).length;
    // Closing means the list is final, so the draft uses it. With nobody on it, that would leave the draft hall empty.
    if (count) await settings.setDraftPool('signups');
    return say(`Signups for **${escapeMarkdown(season)}** are closed with ${count} player${count === 1 ? '' : 's'}.${count ? ' Only they can be drafted now. `/draft-pool` changes that.' : ''}`);
  }
  if (sub === 'add') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral }); // Roblox can be slow to answer
    return interaction.editReply({ content: await addPlayer(interaction, { signups, db, resolveNames }), allowedMentions: { parse: [] } });
  }
  if (sub === 'clear') return say(await askClear({ signups, settings, league }));
  if (sub === 'undo-clear') {
    try {
      const r = await signups.undoClear();
      const put = both(r.signups, r.applications);
      return say(`${put ? `Put back ${put}` : 'Nothing needed putting back'} for **${escapeMarkdown(r.season)}**.${r.newer ? ` ${r.newer} had already been sent in again, so I kept the newer ${r.newer === 1 ? 'one' : 'ones'}.` : ''}`);
    } catch (err) {
      if (err instanceof LeagueError) return say(err.message);
      throw err;
    }
  }
  const { season, open } = await signups.round();
  const rows = await signups.rows(season);
  if (sub === 'owners') return say(await owners({ signups, league, db, rows, season, player: interaction.options.getString('player')?.trim().toLowerCase() }));
  if (sub === 'remove') {
    const name = interaction.options.getString('player', true).trim().toLowerCase();
    const row = rows.find((r) => r.player_name.toLowerCase() === name);
    if (!row) return say(`${escapeMarkdown(name)} isn't signed up for ${escapeMarkdown(season)}.`);
    await signups.remove(row.roblox_user_id);
    return say(`Removed ${escapeMarkdown(row.player_name)} from the ${escapeMarkdown(season)} signups.`);
  }

  const { number } = await league.currentSeason();
  const teamOf = Object.fromEntries((await db('roster').where({ season: number }).whereNull('left_at').whereNotNull('roblox_user_id')).map((r) => [String(r.roblox_user_id), r.team]));
  const linked = new Set((await db('account_links').select('roblox_user_id')).map((r) => String(r.roblox_user_id)));
  const onTeam = rows.filter((r) => teamOf[r.roblox_user_id]).length;
  const applied = new Set((await signups.applications()).map((a) => a.id));
  const line = (r) => [r.player_name, playsAs(r), r.experience, oldNamesOf(r).length && `was ${oldNamesOf(r).join(', ')}`, applied.has(r.roblox_user_id) && 'wants to own a team', linked.has(r.roblox_user_id) ? 'Discord linked' : 'no Discord linked', teamOf[r.roblox_user_id] && `on ${teamOf[r.roblox_user_id]}`, r.note && `"${r.note}"`].filter(Boolean).join(' · ');
  const head = `**${escapeMarkdown(season)}** signups are ${open ? 'open' : 'closed'}: ${rows.length} player${rows.length === 1 ? '' : 's'}.${onTeam ? ` ${onTeam} can't be drafted yet because they're on a roster now.` : ''}`;
  const list = rows.map((r) => escapeMarkdown(line(r))).join('\n');
  if (head.length + list.length < 1900) return say(`${head}\n${list}`.trim());
  return say({ content: head, files: [new AttachmentBuilder(Buffer.from(rows.map(line).join('\n')), { name: 'signups.txt' })] });
}
