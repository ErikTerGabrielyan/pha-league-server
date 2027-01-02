// /free-agency and /waivers, and what the bot says about both in #transactions. The rules are in src/free-agency.js.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, escapeMarkdown } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { isStaff } from './office-bot.js';
import { theme } from './theme.js';

const ts = (ms, style = 'F') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const starText = (s) => (s === null || s === undefined ? 'not rated' : `${s}★`);
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** As many names as fit, and how many were left out. */
function names(list, max = 2500) {
  const out = [];
  let size = 0;
  for (const name of list.map(escapeMarkdown)) {
    if ((size += name.length + 2) > max) return `${out.join(', ')} and ${list.length - out.length} more`;
    out.push(name);
  }
  return out.join(', ');
}
const playerLine = (p) => `**${escapeMarkdown(p.name)}** · ${starText(p.stars)} · ${p.position}${p.backup ? ` (backup: ${p.backup})` : ''}`;
const box = (title, text, color = theme.accent) => new EmbedBuilder().setColor(color).setAuthor({ name: `${theme.brand}  ·  ${title}` }).setDescription(text.slice(0, 4000)).setFooter({ text: theme.footer });
const only = (interaction, m) => interaction.reply({ ...(typeof m === 'string' ? { content: m } : m), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const denied = (interaction) => only(interaction, `Only ${config.transactionRoleNames.join(' or ')} can do that.`);

export async function handleFreeAgency(interaction, { office }) {
  if (!isStaff(interaction)) return denied(interaction);
  const fa = office.freeAgency;
  const sub = interaction.options.getSubcommand();
  try {
    if (sub === 'close') {
      const { round } = await fa.close();
      return await only(interaction, `Free agency for **${escapeMarkdown(round)}** is closed again. Teams can't send or complete contract offers until you use \`/free-agency open\`. Signups are still open, so use \`/signups close\` if you need to.`);
    }
    if (sub === 'status') {
      const s = await fa.status();
      if (!s.state) return await only(interaction, s.held ? `Free agency for **${escapeMarkdown(s.name)}** isn't open yet, so teams can't offer contracts. Use \`/free-agency open\` after the draft.` : `**${escapeMarkdown(s.name)}** has no free agency step right now: any free agent with a linked Discord can be offered a contract.`);
      const when = s.state.waiversAt ? `Claims have been open since ${ts(s.state.waiversAt)}.` : s.opensAt ? `Claims open ${ts(s.opensAt)}, in week ${s.rules.week}.` : `There's no game in week ${s.rules.week} or later on the schedule yet. Claims open by themselves once there is, or with \`/waivers open\`.`;
      return await only(interaction, `Free agency for **${escapeMarkdown(s.state.round)}** has been open since ${ts(s.state.openedAt)}.\n**${plural(s.players.length, 'player')}** on waivers. ${when}`);
    }
    const p = await fa.preview();
    const text = [
      `**${plural(p.free.length, 'player')}** become free agents, and teams can offer them contracts right away.`,
      names(p.free.map((x) => x.name)),
      p.picks ? `The draft ended ${ts(p.cutoff)}, with its last pick (${p.picks} made). Anyone who signed up after that goes on waivers until week ${p.week}.` : `⚠️ **No draft picks are saved for ${escapeMarkdown(p.name)}.** Is the draft done? Anyone who signs up after you press the button goes on waivers until week ${p.week}.`,
      p.late.length && `**Already on waivers:** ${names(p.late, 500)}`,
      p.test && `⚠️ **${escapeMarkdown(p.name)} is a test season.** Start the real one with \`/new-season\` before the draft.`,
      !p.test && p.round.toLowerCase() !== p.name.toLowerCase() && `⚠️ The signup list is for **${escapeMarkdown(p.round)}**, but the season is called **${escapeMarkdown(p.name)}**.`,
      'This also opens signups for late joiners and posts the news in the transactions channel.',
    ].filter(Boolean).join('\n\n');
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`fa:open:${p.season}`).setLabel('Open free agency').setStyle(ButtonStyle.Success));
    return await only(interaction, { embeds: [box('FREE AGENCY', text)], components: [row] });
  } catch (err) {
    if (err instanceof LeagueError) return only(interaction, err.message);
    throw err;
  }
}

export async function handleFreeAgencyButton(interaction, { office }) {
  if (!isStaff(interaction)) return denied(interaction);
  try {
    if (String((await office.freeAgency.status()).season) !== interaction.customId.split(':')[2]) throw new LeagueError('season_changed', 'A new season has started since. Use /free-agency open again.');
    const p = await office.freeAgency.open({ by: `discord:${interaction.user.id}` });
    return await interaction.update({ content: `Free agency is open. **${plural(p.free.length, 'player')}** can sign with any team now. Opened it too early? Use \`/free-agency close\`.`, embeds: [], components: [] });
  } catch (err) {
    if (err instanceof LeagueError) return interaction.update({ content: err.message, embeds: [], components: [] });
    throw err;
  }
}

export async function handleWaivers(interaction, { office, league }) {
  const fa = office.freeAgency;
  const sub = interaction.options.getSubcommand();
  if (sub !== 'list' && !isStaff(interaction)) return denied(interaction);
  try {
    if (sub === 'open') {
      const r = await fa.startWaivers();
      return await only(interaction, `Claims are open until ${ts(r.closesAt)}. **${plural(r.players.length, 'player')}** on waivers.`);
    }
    if (sub === 'settings') {
      const r = await fa.setRules({ week: interaction.options.getInteger('week'), hours: interaction.options.getInteger('hours') });
      return await only(interaction, `Claims open in **week ${r.week}**, and teams have **${plural(r.hours, 'hour')}** to claim a player. If claims are already open this season, its times stay as they were.`);
    }
    if (sub === 'clear') {
      const p = await fa.clear({ player: interaction.options.getString('player', true) });
      return await only(interaction, `**${escapeMarkdown(p.name)}** is off waivers and can sign with any team.`);
    }
    const s = await fa.status();
    if (!s.state) return await only(interaction, 'Waivers start after the draft, for players who join late.');
    const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t.name]));
    const text = [
      s.state.waiversAt ? 'Teams claim players with `/gm claim`.' : `Players here can't play yet. Teams can claim them in week ${s.rules.week}.`,
      s.players.length ? s.players.slice(0, 40).map((p) => `${playerLine(p)}${p.closesAt ? ` · until ${ts(p.closesAt, 'f')}` : ''}`).join('\n') + (s.players.length > 40 ? `\nand ${s.players.length - 40} more` : '') : '_Nobody is on waivers._',
      `**Order if claims were settled now:** ${s.order.map((c, i) => `${i + 1}. ${escapeMarkdown(teams[c] ?? c)}`).join('  ')}`,
    ].join('\n\n');
    return await only(interaction, { embeds: [box('WAIVERS', text)] });
  } catch (err) {
    if (err instanceof LeagueError) return only(interaction, err.message);
    throw err;
  }
}

export async function freeAgencyAutocomplete(interaction, { office }) {
  const q = String(interaction.options.getFocused(true).value ?? '').toLowerCase();
  const { players } = await office.freeAgency.status();
  return interaction.respond(players.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 25).map((p) => ({ name: `${p.name} · ${starText(p.stars)}`, value: p.id })));
}

/** The news in #transactions, and DMs to the people it's about. */
export function wireFreeAgency(client, { office, league, linking, logger = console }) {
  const post = async (embed) => {
    if (!config.transactionsChannelId) return;
    const ch = await client.channels.fetch(config.transactionsChannelId);
    await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
  };
  const dm = async (discordId, embed) => {
    try {
      await (await client.users.fetch(discordId)).send({ embeds: [embed] });
    } catch {
      /* DMs closed */
    }
  };
  const dmPlayer = async (robloxId, embed) => {
    const link = await linking?.getLinkByRoblox(robloxId);
    if (link) await dm(link.discordUserId, embed);
  };
  office.events.on('free_agency', async (ev) => {
    try {
      if (ev.action === 'opened') {
        await post(box('FREE AGENCY', `**Free agency for ${escapeMarkdown(ev.round)} is open.** ${plural(ev.free.length, 'player')} can sign with any team.\n\n${names(ev.free.map((p) => p.name))}\n\nOwners and coaches: offer a contract with \`/gm sign\` or in the Front Office.\n\nJoining now? Sign up in the Front Office. You go on waivers and can't play until week ${ev.week}, then teams claim you, worst record first.`));
      } else if (ev.action === 'waivers') {
        const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t.name]));
        const list = ev.players.slice(0, 40).map(playerLine).join('\n') || '_Nobody is on waivers yet._';
        const embed = box('WAIVERS', `**Claims are open until ${ts(ev.closesAt)}.**\n\n${list}\n\nOwners and coaches: claim players with \`/gm claim\`. Other teams can't see your claims.\n\n**Order right now, worst record first:** ${ev.order.map((c, i) => `${i + 1}. ${escapeMarkdown(teams[c] ?? c)}`).join('  ')}`);
        await post(embed);
        if (!ev.players.length) return;
        const managers = new Set();
        for (const code of ev.order) for (const id of await office.managersOf(code)) managers.add(id);
        for (const id of managers) await dmPlayer(id, embed);
      } else if (ev.action === 'joined') {
        await post(box('WAIVERS', `${playerLine(ev.player)}\njoined late and is on waivers until ${ts(ev.player.closesAt)}. Owners and coaches: \`/gm claim\`.`));
      } else if (ev.action === 'settled') {
        const lines = [
          ...ev.claimed.map((p) => `**${escapeMarkdown(p.name)}** → ${escapeMarkdown(p.team.name)}`),
          ev.cleared.length && `\nNot claimed, and free to sign with any team: ${names(ev.cleared.map((p) => p.name))}`,
        ].filter(Boolean);
        await post(box('WAIVER RESULTS', lines.join('\n')));
        for (const p of ev.claimed) await dmPlayer(p.id, box('WAIVERS', `The **${escapeMarkdown(p.team.name)}** claimed you off waivers. You're on their roster and can play now.`, theme.success));
        for (const p of ev.cleared) await dmPlayer(p.id, box('WAIVERS', 'No team claimed you, so you\'re a free agent now. Any team can offer you a contract. Post with `/lft` to tell them you\'re looking.'));
        for (const f of ev.failed) {
          const [where, id] = String(f.madeBy ?? '').split(':');
          const note = box('WAIVERS', `Your claim on **${escapeMarkdown(f.player)}** didn't go through: ${f.why}`, theme.warning);
          await (where === 'discord' ? dm(id, note) : dmPlayer(id, note));
        }
      }
    } catch (err) {
      logger.warn(`[bot] free agency post failed: ${err.message}`);
    }
  });
}
