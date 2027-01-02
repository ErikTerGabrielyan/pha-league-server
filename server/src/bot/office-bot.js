// Discord side of the front office: turns offers, signings, trades and schedule changes made anywhere
// (the hub/game or Discord) into #transactions / #schedule posts, role changes and DMs with Accept/Decline buttons.
// Also /schedule and /team-owner.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } from 'discord.js';
import { config } from '../config.js';
import { JERSEYS, SPECIAL } from '../kits.js';
import { LeagueError } from '../league.js';
import { offerEnded } from '../office.js';
import { setOpenMinutes } from '../arena-games.js';
import { moveOf, postMove, postSignup, tradeMoves } from './move-bars.js';
import { syncTeamRoles } from './team-roles.js';
import { quietHere } from './channel-guard.js';
import { theme } from './theme.js';

const ts = (ms, style = 'F') => (ms ? `<t:${Math.floor(ms / 1000)}:${style}>` : 'TBD');
const hex = (c) => {
  const v = Number.parseInt(String(c ?? '').replace('#', ''), 16);
  return Number.isFinite(v) ? v : theme.accent;
};

export function isStaff(interaction) {
  const m = interaction.member;
  if (!m) return false;
  if (m.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  return m.roles?.cache?.some((r) => config.transactionRoleNames.includes(r.name)) ?? false;
}

async function send(client, channelId, payload) {
  if (!channelId) return null;
  try {
    const ch = await client.channels.fetch(channelId);
    if (ch?.isTextBased()) return await ch.send({ allowedMentions: { parse: [] }, ...payload });
  } catch {
    /* a post must never undo a move */
  }
  return null;
}

/** Put a player's roles right after a move. A post must never fail because of them. */
async function syncMemberRoles(client, ctx, robloxUserId) {
  if (!robloxUserId || !config.discordGuildId) return;
  try {
    const { notes } = await syncTeamRoles(await client.guilds.fetch(config.discordGuildId), ctx, { robloxUserId });
    for (const n of notes) ctx.logger?.warn?.(`[bot] roles of ${robloxUserId}: ${n}`);
  } catch {
    /* Discord is having trouble */
  }
}

/** One line saying what an offer is, for DMs, lists and the staff channel. */
export function offerSummary(o, teams = {}) {
  const name = (c) => `**${teams[c]?.name ?? c}**`;
  const list = (a) => (a ?? []).filter(Boolean).join(', ') || 'nothing';
  switch (o.kind) {
    case 'sign':
      return `${name(o.fromTeam)} offer **${o.name}** a contract${o.role === 'HC' ? ' as head coach' : o.role === 'AHC' ? ' as assistant coach' : ''}${(o.stars ?? o.rating ?? null) === null ? '' : ` (${o.stars ?? o.rating}★)`}.`;
    case 'trade':
      return `${name(o.fromTeam)} give ${list(o.giveNames)} to ${name(o.toTeam)} and get ${list(o.getNames)}.`;
    case 'move':
      if (o.postpone) return `${name(o.fromTeam)} ask ${name(o.toTeam)} to postpone their game on ${ts(o.was)}, with a new time to be agreed later.`;
      if (o.instead) return `${name(o.fromTeam)} can't do ${ts(o.instead)}. They offer ${name(o.toTeam)} ${ts(o.at)} instead.`;
      return `${name(o.fromTeam)} ask ${name(o.toTeam)} to ${o.was ? `move their game from ${ts(o.was)} to` : 'play their postponed game on'} ${ts(o.at)}.`;
    case 'game':
      return o.instead ? `${name(o.fromTeam)} can't do ${ts(o.instead)}. They offer ${name(o.toTeam)} ${ts(o.at)} instead.` : `${name(o.fromTeam)} want to play ${name(o.toTeam)} on ${ts(o.at)}${o.venue ? ` at ${o.venue}` : ''}.`;
    case 'brand':
      return `${name(o.fromTeam)} want to change their ${[o.name && `name to **${o.name}**`, (o.primary || o.secondary) && `colors to ${[o.primary, o.secondary].filter(Boolean).join(' and ')}`, o.logo && `logo to [image ${o.logo}](https://create.roblox.com/store/asset/${o.logo})`, o.picture && 'logo to the one in the picture'].filter(Boolean).join(', ')}.`;
    default:
      return `${name(o.fromTeam)} sent an offer.`;
  }
}

export const NO_ROOM = "There's no room under the star cap right now. It can go through once there is.";

const KIND_TITLE = { sign: 'CONTRACT OFFER', trade: 'TRADE OFFER', move: 'GAME MOVE REQUEST', game: 'SCHEDULE REQUEST', brand: 'TEAM CHANGE REQUEST' };

export function offerButtons(id, prefix = '', kind = '') {
  const other = ['move', 'game'].includes(kind) ? [new ButtonBuilder().setCustomId(`offer:${id}:counter`).setLabel(`${prefix}Offer another time`).setStyle(ButtonStyle.Primary)] : [];
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`offer:${id}:accept`).setLabel(`${prefix}Accept`).setStyle(ButtonStyle.Success),
    ...other,
    new ButtonBuilder().setCustomId(`offer:${id}:decline`).setLabel(`${prefix}Decline`).setStyle(ButtonStyle.Secondary)
  );
}

/** The plain #transactions post for a draft pick. The pick card takes its place when cards go to the same channel. */
export function postPlainPick(client, ev, ctx = {}) {
  const { team, transaction } = ev.result;
  const embed = new EmbedBuilder()
    .setColor(hex(team.primary))
    .setAuthor({ name: `${theme.brand}  ·  DRAFT` })
    .setTitle(`Pick ${ev.overall}: ${team.name} select ${ev.player}`)
    .setDescription(transaction.note)
    .setFooter({ text: theme.footer })
    .setTimestamp();
  return postMove(client, embed, [moveOf(transaction, team, ev.robloxUserId, { round: ev.round, pick: ev.overall })], ctx);
}

export function wireOfficeEvents(client, { office, league, linking, settings = null, media = null, logos = null, gameTimes = async () => '', logger = console }) {
  const bars = { media, settings, logger };
  // Changes to games, and games two teams agreed on, go to #game-times once staff picked that channel. Planned games and
  // weeks always go to #schedule.
  const changesChannel = async () => (await gameTimes()) || config.scheduleChannelId;
  office.events.on('transaction', async (ev) => {
    try {
      if (ev.kind === 'sign') {
        const { team, stars, transaction } = ev.result;
        await syncMemberRoles(client, { league, linking, logger }, ev.robloxUserId);
        const embed = new EmbedBuilder()
          .setColor(hex(team.primary))
          .setAuthor({ name: `${theme.brand}  ·  SIGNING` })
          .setTitle(`${team.name} sign ${ev.player}`)
          .setDescription(transaction.note || `Signed from free agency${stars === null ? '' : ` · ${stars}★`}`)
          .setFooter({ text: ev.via === 'offer' ? `${theme.footer} · offer accepted` : theme.footer })
          .setTimestamp();
        await postMove(client, embed, [moveOf(transaction, team, ev.robloxUserId)], bars);
      } else if (ev.kind === 'signup') {
        await postSignup(client, ev, bars);
      } else if (ev.kind === 'draft') {
        const { team } = ev.result;
        if (ev.robloxUserId) await syncMemberRoles(client, { league, linking, logger }, ev.robloxUserId);
        if (!(await settings?.cardReplacesPost(ev))) await postPlainPick(client, ev, bars);
      } else if (ev.kind === 'draft_undo') {
        if (ev.robloxUserId) await syncMemberRoles(client, { league, linking, logger }, ev.robloxUserId);
        await send(client, config.transactionsChannelId, {
          embeds: [new EmbedBuilder().setColor(theme.warning).setAuthor({ name: `${theme.brand}  ·  DRAFT` }).setTitle(`Pick ${ev.overall} was taken back`).setDescription(`${ev.player} is available again`).setFooter({ text: theme.footer }).setTimestamp()],
        });
      } else if (ev.kind === 'release') {
        const { team, transaction } = ev.result;
        await syncMemberRoles(client, { league, linking, logger }, ev.robloxUserId);
        const embed = new EmbedBuilder().setColor(theme.warning).setAuthor({ name: `${theme.brand}  ·  RELEASE` }).setTitle(`${team.name} release ${ev.player}`).setDescription('Back to free agency').setFooter({ text: theme.footer }).setTimestamp();
        await postMove(client, embed, [moveOf(transaction, team, ev.robloxUserId)], bars);
      } else if (ev.kind === 'trade') {
        const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
        for (const m of ev.result.moved) {
          await syncMemberRoles(client, { league, linking, logger }, m.robloxUserId);
        }
        const lines = ev.result.transactions.map((t) => `**${t.player}** → ${teams[t.to_team]?.name ?? t.to_team}`).join('\n');
        const embed = new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  TRADE` }).setTitle('Trade completed').setDescription(lines).setFooter({ text: theme.footer }).setTimestamp();
        await postMove(client, embed, tradeMoves(ev.result.moved, teams), bars);
      }
    } catch (e) {
      logger.warn('[bot] transaction post failed', e.message);
    }
  });

  // An offer's message follows the offer: it says when it's on hold, and when it ended it says why and loses its buttons.
  const shown = new Map(); // offer ID -> whether its messages say it's on hold
  const HOLD = 'On hold';
  async function refreshSent() {
    for (const o of await office.sentOffers()) {
      const open = o.status === 'pending';
      if (open && o.held === shown.get(o.id)) continue;
      let later = false;
      for (const [channelId, messageId] of o.messages) {
        try {
          const msg = await (await client.channels.fetch(channelId)).messages.fetch(messageId);
          if (!msg.components?.length) continue; // it says so already: this is where they answered
          const embed = new EmbedBuilder(msg.embeds[0]?.data ?? {});
          if (open && !o.held && !(embed.data.fields ?? []).some((f) => f.name === HOLD)) continue; // nothing to change
          embed.setFields((embed.data.fields ?? []).filter((f) => f.name !== HOLD));
          if (open) await msg.edit({ embeds: [o.held ? embed.addFields({ name: HOLD, value: NO_ROOM }) : embed] });
          else await msg.edit({ embeds: [embed.setColor(theme.muted).addFields({ name: 'Closed', value: offerEnded(o) })], components: [] });
        } catch (err) {
          if (typeof err?.code !== 'number' || err.status >= 500) later = true; // Discord is having trouble. A deleted message is fine.
        }
      }
      if (later) continue;
      if (open) shown.set(o.id, o.held);
      else {
        shown.delete(o.id);
        await office.forgetSent(o.id);
      }
    }
  }
  let refreshing = Promise.resolve();
  const refresh = () => (refreshing = refreshing.then(refreshSent).catch((e) => logger.warn(`[bot] could not update offer messages: ${e.message}`)));
  office.events.on('offers', refresh);
  setInterval(() => void office.sweepOffers(), 10 * 60_000).unref(); // offers that ran out, and a new star cap
  const remember = async (o, msg) => {
    if (!msg?.id) return;
    shown.set(o.id, false);
    await office.offerSent(o.id, msg.channelId, msg.id);
    await refresh(); // it may have ended meanwhile
  };

  office.events.on('offer', async (ev) => {
    const o = ev.offer;
    if (ev.action !== 'made' || ev.counter) void refresh();
    if (o.kind === 'brand') void logos?.tidy().catch((e) => logger.warn(`[logos] ${e.message}`));
    if (ev.action === 'no_room') {
      try {
        const maker = await office.makerOf(o);
        if (maker) await (await client.users.fetch(maker)).send({ embeds: [new EmbedBuilder().setColor(theme.warning).setAuthor({ name: `${theme.brand}  ·  CONTRACT OFFER` }).setTitle(`${o.name} tried to sign, but there's no room`).setDescription(`${ev.why}\n\nMake room and they can accept again, or take the offer back with /gm offers and send one that names who you'd release.`).setFooter({ text: theme.footer })] });
      } catch {
        /* DMs closed */
      }
      return;
    }
    if (['accepted', 'declined'].includes(ev.action)) {
      // Tell whoever sent it.
      try {
        const maker = await office.makerOf(o);
        if (!maker) return;
        const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
        const yes = ev.action === 'accepted';
        await (await client.users.fetch(maker)).send({
          embeds: [new EmbedBuilder().setColor(yes ? theme.success : theme.muted).setAuthor({ name: `${theme.brand}  ·  ${KIND_TITLE[o.kind]}` }).setTitle(yes ? 'Accepted' : 'Declined').setDescription(offerSummary(o, teams)).setFooter({ text: theme.footer })],
        });
      } catch {
        /* DMs closed */
      }
      return;
    }
    if (ev.action === 'made' && o.kind !== 'sign') {
      const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
      const payload = {
        embeds: [
          new EmbedBuilder()
            .setColor(hex(teams[o.fromTeam]?.primary))
            .setAuthor({ name: `${theme.brand}  ·  ${KIND_TITLE[o.kind]}` })
            .setDescription(`${offerSummary(o, teams)}\n\nAnswer here${o.kind === 'brand' ? '' : ', with /gm offers, or in the Front Office'}. Expires ${ts(o.expiresAt, 'R')}.`)
            .setFooter({ text: theme.footer }),
        ],
        components: [offerButtons(o.id, '', o.kind)],
      };
      if (o.picture) {
        const p = await logos?.picture(o.picture);
        if (!p) return;
        payload.embeds[0].setImage('attachment://logo.png');
        return void (await remember(o, await send(client, await logos.staffChannel(), { ...payload, files: [{ attachment: p.image, name: 'logo.png' }] })));
      }
      if (o.kind === 'brand') return void (await remember(o, await send(client, config.staffChannelId || config.logChannelId, payload)));
      for (const id of await office.answerersOf(o)) {
        try {
          await remember(o, await (await client.users.fetch(id)).send(payload));
        } catch {
          /* DMs closed: they can still answer with /gm offers or in the hub */
        }
      }
      return;
    }
    if (ev.action !== 'made' || !ev.discordUserId) return;
    try {
      const user = await client.users.fetch(ev.discordUserId);
      const msg = await user.send({
        embeds: [
          new EmbedBuilder()
            .setColor(hex(ev.team?.primary))
            .setAuthor({ name: `${theme.brand}  ·  CONTRACT OFFER` })
            .setTitle(`${ev.team?.name ?? o.fromTeam} want to sign you`)
            .setDescription(`${o.role && o.role !== 'P' ? `Role: **${o.role === 'HC' ? 'Head coach' : 'Assistant coach'}**\n` : ''}${(o.stars ?? o.rating ?? null) === null ? '' : `Rating: **${o.stars ?? o.rating}★**\n`}Answer here or in the Front Office. This offer expires ${ts(o.expiresAt, 'R')}.`)
            .setFooter({ text: theme.footer }),
        ],
        components: [offerButtons(o.id)],
      });
      await remember(o, msg);
    } catch {
      /* DMs closed: they can still answer in the hub */
    }
  });

  // A renamed or recolored team: its Discord role follows, and the league hears about it.
  office.events.on('brand', async ({ before, after }) => {
    try {
      if (config.discordGuildId) {
        const guild = await client.guilds.fetch(config.discordGuildId);
        const role = guild.roles.cache.find((r) => r.name === before.name);
        if (role) await role.edit({ name: after.name, color: hex(after.primary), reason: `${config.leagueShort} team change` }).catch((e) => logger.warn(`[bot] could not update the ${before.name} role: ${e.message}`));
      }
      const what = [before.name !== after.name && `Now called **${after.name}**`, (before.primary !== after.primary || before.secondary !== after.secondary) && 'New colors', (before.picture !== after.picture || (after.logo && before.logo !== after.logo)) && 'New logo'].filter(Boolean);
      await send(client, config.transactionsChannelId, {
        embeds: [new EmbedBuilder().setColor(hex(after.primary)).setAuthor({ name: `${theme.brand}  ·  TEAM CHANGE` }).setTitle(before.name).setDescription(what.join('\n') || 'Updated').setFooter({ text: theme.footer }).setTimestamp()],
      });
    } catch (e) {
      logger.warn('[bot] team change post failed', e.message);
    }
    if (!logos || !after.picture || after.picture === before.picture) return;
    try {
      const r = await logos.publish(after.code);
      const p = await logos.picture(after.picture);
      if (!r.done && p) await send(client, await logos.staffChannel(), { content: `**${after.name}** have their new logo in Discord graphics. ${r.why}`, files: [{ attachment: p.image, name: `${after.code}.png` }] });
    } catch (e) {
      logger.warn(`[logos] ${after.code}: ${e.message}`);
    }
  });

  office.events.on('schedule', async (ev) => {
    try {
      if (['cleared', 'jersey'].includes(ev.action) || (['season', 'week'].includes(ev.action) && !ev.announce)) return;
      const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
      if (ev.action === 'season') return void (await send(client, config.scheduleChannelId, seasonPost(ev.games, teams)));
      if (ev.action === 'week') return void (await send(client, config.scheduleChannelId, weekPost(ev, teams)));
      const g = ev.game;
      const title = `${teams[g.away]?.name ?? g.away} @ ${teams[g.home]?.name ?? g.home}`;
      const what = { added: ev.agreed ? 'Game agreed' : 'Game scheduled', moved: 'Game moved', cancelled: 'Game cancelled', postponed: 'Game postponed', edited: ev.swapped ? 'Home and away switched' : ev.primetime ? 'Primetime game' : 'Game changed' }[ev.action] ?? 'Schedule update';
      const desc =
        ev.action === 'moved'
          ? `Now ${ts(g.startsAt)} (${ts(g.startsAt, 'R')})\n~~${ts(ev.from)}~~`
          : ev.action === 'postponed'
            ? `~~${ts(g.startsAt)}~~\nNew time to be agreed.`
          : ev.action === 'cancelled'
            ? `~~${ts(g.startsAt)}~~`
            : ev.action === 'edited'
              ? [g.status === 'postponed' ? 'Waiting for a new time' : ts(g.startsAt), ev.swapped && `**${teams[g.home]?.name ?? g.home}** are now at home.`, ev.primetime === true && 'Now a primetime game: teams can wear an alternate or color rush.', ev.primetime === false && 'No longer a primetime game.'].filter(Boolean).join('\n')
            : `${ts(g.startsAt)} (${ts(g.startsAt, 'R')})${g.primetime ? '\n⭐ Primetime' : ''}${g.venue ? `\n${g.venue}` : ''}`;
      await send(client, ev.action === 'added' && !ev.agreed ? config.scheduleChannelId : await changesChannel(), {
        embeds: [new EmbedBuilder().setColor(ev.action === 'cancelled' ? theme.danger : hex(teams[g.home]?.primary)).setAuthor({ name: `${theme.brand}  ·  ${what.toUpperCase()}` }).setTitle(title).setDescription(desc).setFooter({ text: `${theme.footer} · ${g.id}` })],
      });
      // Two teams agreed on a game themselves, so no league staff saw the warning.
      if (ev.agreed && ev.warnings?.length) await send(client, config.staffChannelId, { content: `After the extra game **${title}**:\n${ev.warnings.map((w) => `• ${w}`).join('\n')}\nSee everyone's count with \`/schedule balance\`.` });
    } catch (e) {
      logger.warn('[bot] schedule post failed', e.message);
    }
  });
}

/** " ⭐ Primetime", and who wears something special. */
const primetimeText = (g, teams = {}) => {
  if (!g.primetime) return '';
  const worn = ['home', 'away'].filter((s) => SPECIAL.includes(g.jerseys?.[s])).map((s) => `${teams[g[s]]?.name ?? g[s]} in ${JERSEYS[g.jerseys[s]].toLowerCase()}`);
  return ` ⭐ Primetime${worn.length ? ` (${worn.join(', ')})` : ''}`;
};
const ONE_POST = 40;
/** One post for a week that was just released. */
function weekPost({ week, games }, teams) {
  const name = (c) => teams[c]?.name ?? c;
  const lines = games.slice(0, ONE_POST).map((g) => `${ts(g.startsAt, 'f')} · **${name(g.away)} @ ${name(g.home)}**${primetimeText(g, teams)}`);
  if (games.length > lines.length) lines.push(`and ${games.length - lines.length} more`);
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(theme.accent)
        .setAuthor({ name: `${theme.brand}  ·  SCHEDULE` })
        .setTitle(`Week ${week} is out`)
        .setDescription(`${lines.join('\n')}\n\nOwners and coaches can offer a new time in the Front Office or with /gm move.`.slice(0, 4000))
        .setFooter({ text: theme.footer }),
    ],
  };
}

/** One post for a whole season: the opening week, and where to find the rest. */
function seasonPost(games, teams) {
  const name = (c) => teams[c]?.name ?? c;
  const opening = games.filter((g) => g.week === games[0].week);
  const lines = opening.slice(0, 20).map((g) => `${ts(g.startsAt, 'f')} · **${name(g.away)} @ ${name(g.home)}**${primetimeText(g, teams)}`);
  if (opening.length > lines.length) lines.push(`and ${opening.length - lines.length} more`);
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(theme.accent)
        .setAuthor({ name: `${theme.brand}  ·  SEASON SCHEDULE` })
        .setTitle(`The schedule is out: ${games.length} games`)
        .setDescription(`${ts(games[0].startsAt, 'D')} to ${ts(games.at(-1).startsAt, 'D')}\n\n**First week**\n${lines.join('\n')}`.slice(0, 4000))
        .setFooter({ text: `${theme.footer} · see your team's games with /schedule list` }),
    ],
  };
}

export async function handleOfferButton(interaction, { office, linking }) {
  const [, id, choice] = interaction.customId.split(':');
  const links = await linking.getLinksByDiscord(interaction.user.id);
  const main = links.find((l) => l.linkType === 'main') ?? links[0];
  const done = (text, color) => {
    // The /gm offers list has several offers in one message: keep the others' buttons.
    const rest = (interaction.message.components ?? []).filter((r) => !(r.components ?? []).some((c) => String(c.customId ?? '').startsWith(`offer:${id}:`)));
    return interaction.update({ embeds: [new EmbedBuilder(interaction.message.embeds[0]?.data ?? {}).setColor(color).addFields({ name: 'Answer', value: text })], components: rest });
  };
  try {
    const staff = isStaff(interaction);
    if (!main && !staff) throw new LeagueError('not_linked', 'Link your Roblox account first.');
    if (choice === 'counter') return interaction.showModal(timeForm(id));
    if (choice === 'time') {
      const o = await office.counterOffer({ id, at: interaction.fields.getTextInputValue('when'), actor: { robloxUserId: main?.robloxUserId, discordUserId: interaction.user.id, staff } });
      return done(`You offered ${ts(o.at)} instead. They answer next.`, theme.accent);
    }
    const { message } = await office.answerOffer({ id, accept: choice === 'accept', actor: { robloxUserId: main?.robloxUserId, discordUserId: interaction.user.id, staff } });
    return done(message, choice === 'accept' ? theme.success : theme.muted);
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.reply({ content: err.message, flags: MessageFlags.Ephemeral });
  }
}

const timeForm = (id) =>
  new ModalBuilder()
    .setCustomId(`offer:${id}:time`)
    .setTitle('Offer another time')
    .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('when').setLabel('New time, in Eastern time').setPlaceholder('2027-02-06 8:30 pm').setStyle(TextInputStyle.Short).setMaxLength(30).setRequired(true)));

/** "Kyoto Kitsune wear their alternate at home, Toronto Wizards their away jersey." */
export async function wearText(league, g) {
  const name = async (c) => (await league.getTeam(c)).name;
  const what = (j) => `their ${JERSEYS[j].toLowerCase()} jersey`;
  return `${g.primetime ? '⭐ Primetime. ' : ''}At home, ${await name(g.home)} wear ${what(g.jerseys.home)}. Away, ${await name(g.away)} wear ${what(g.jerseys.away)}.`;
}

export async function handleSchedule(interaction, { office, league, guard = null, settings = null }) {
  const sub = interaction.options.getSubcommand();
  try {
    if (sub === 'list') {
      const team = interaction.options.getString('team');
      const { number: season } = await league.currentSeason();
      const games = await office.upcoming({ team, season, limit: 15 });
      const late = (await office.upcoming({ team, season, limit: 100, includeLive: false, also: ['postponed'] })).filter((g) => g.status === 'postponed').slice(0, 10);
      const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
      const list = games.length ? games.map((g) => `${ts(g.startsAt, 'f')} · **${teams[g.away]?.name ?? g.away} @ ${teams[g.home]?.name ?? g.home}**${primetimeText(g, teams)}${g.status === 'live' ? ' · 🔴 LIVE' : ''}\n\`${g.id}\``).join('\n') : 'Nothing scheduled yet.';
      const text = [list, ...(late.length ? ['', '**Postponed, waiting for a new time**', ...late.map((g) => `${teams[g.away]?.name ?? g.away} @ ${teams[g.home]?.name ?? g.home}`)] : [])].join('\n').slice(0, 4000);
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  SCHEDULE` }).setDescription(text).setFooter({ text: `${theme.footer} · times show in your own time zone` })], ...(await quietHere(interaction, guard)) });
    }
    if (!isStaff(interaction)) {
      return interaction.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can change the schedule here. Teams can ask to move a game in the Front Office.`, flags: MessageFlags.Ephemeral });
    }
    if (sub === 'join-opens') {
      const minutes = interaction.options.getInteger('minutes', true);
      await setOpenMinutes(settings, minutes);
      return interaction.reply({ content: `Each game's arena now opens ${minutes} minutes before game time. Staff can go in any time.`, flags: MessageFlags.Ephemeral });
    }
    const actor = { discordUserId: interaction.user.id, staff: true };
    if (sub === 'balance') {
      const b = await office.balance();
      if (!b.teams.length) return interaction.reply({ content: 'There are no games this season yet.', flags: MessageFlags.Ephemeral });
      const rows = b.teams.map((t) => `${t.name.slice(0, 24).padEnd(24)} ${String(t.home).padStart(4)} ${String(t.away).padStart(4)} ${String(t.primetime).padStart(9)}`);
      const text = `\`\`\`\n${'Team'.padEnd(24)} Home Away Primetime\n${rows.join('\n')}\n\`\`\``;
      const fix = b.problems.length ? `**Not even**\n${b.problems.map((p) => `• ${p}`).join('\n')}\n\nSwitch home and away or add primetime with \`/schedule edit\`.` : `Home and away are even${b.primetime ? ', and every team has a primetime game' : '. There are no primetime games yet'}.`;
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(b.problems.length ? theme.warning : theme.accent).setAuthor({ name: `${theme.brand}  ·  HOME, AWAY AND PRIMETIME` }).setDescription(`${text}\n${fix}`.slice(0, 4000)).setFooter({ text: 'Counts weeks that are not released yet. Only you can see this' })], flags: MessageFlags.Ephemeral });
    }
    if (sub === 'jersey') {
      const g = await office.chooseJersey({ id: interaction.options.getString('game', true), team: interaction.options.getString('team', true), jersey: interaction.options.getString('jersey', true), actor });
      return interaction.reply({ content: await wearText(league, g), flags: MessageFlags.Ephemeral });
    }
    let game;
    if (sub === 'edit') {
      game = await office.editGame({ id: interaction.options.getString('game', true), swap: interaction.options.getBoolean('swap_sides') ?? false, primetime: interaction.options.getBoolean('primetime'), actor });
    } else if (sub === 'add') {
      game = await office.scheduleGame({ home: interaction.options.getString('home', true), away: interaction.options.getString('away', true), startsAt: interaction.options.getString('when', true), venue: interaction.options.getString('venue'), actor });
    } else if (sub === 'move') {
      game = await office.rescheduleGame({ id: interaction.options.getString('game', true), startsAt: interaction.options.getString('when', true), actor });
    } else if (sub === 'postpone') {
      game = await office.postponeGame({ id: interaction.options.getString('game', true), actor });
    } else if (sub === 'cancel') {
      game = await office.cancelGame({ id: interaction.options.getString('game', true), actor });
    }
    const verb = { add: 'Scheduled', move: 'Moved', postpone: 'Postponed', cancel: 'Cancelled', edit: 'Changed' }[sub];
    const warn = game.warnings?.length ? `\n⚠️ ${game.warnings.join('\n⚠️ ')}\nSee everyone's count with \`/schedule balance\`, and switch home and away or add primetime with \`/schedule edit\`.` : '';
    return interaction.reply({ content: `${verb} \`${game.id}\` (${ts(game.startsAt)}).${sub === 'edit' ? ` ${await wearText(league, game)}` : ''}${warn}`.slice(0, 2000), flags: MessageFlags.Ephemeral });
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.reply({ content: err.message, flags: MessageFlags.Ephemeral });
  }
}

export async function handleTeamOwner(interaction, { office, league, linking }) {
  const team = interaction.options.getString('team', true);
  const member = interaction.options.getUser('member');
  const rid = interaction.options.getString('roblox_id');
  try {
    let id = rid;
    if (member) {
      const links = await linking.getLinksByDiscord(member.id);
      id = (links.find((l) => l.linkType === 'main') ?? links[0])?.robloxUserId;
      if (!id) throw new LeagueError('not_linked', `<@${member.id}> hasn't linked a Roblox account yet.`);
    }
    const r = await office.setOwner({ team, robloxUserId: id || null });
    // The team's role goes with the ownership. Somebody who is still on the roster keeps it.
    const notes = new Set();
    for (const who of new Set([r.previous, r.ownerRobloxId].filter(Boolean))) {
      const done = await syncTeamRoles(interaction.guild, { league, linking }, { robloxUserId: who }).catch(() => ({ notes: [`I couldn't change the roles of Roblox user ${who}`], linked: true }));
      for (const n of done.linked ? done.notes : [`Roblox user ${who} hasn't linked Discord, so their roles are as they were`]) notes.add(n);
    }
    return interaction.reply({ content: [id ? `${r.team.name}'s owner is now Roblox user \`${id}\`.` : `${r.team.name} has no owner now.`, ...[...notes].map((n) => `• ${n}`)].join('\n'), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return interaction.reply({ content: err.message, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
}

export async function handleRate(interaction, { league, linking }) {
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return reply('Only league staff can rate players.');
  try {
    const member = interaction.options.getUser('member');
    let player = interaction.options.getString('player');
    if (member) {
      const links = await linking.getLinksByDiscord(member.id);
      player = (links.find((l) => l.linkType === 'main') ?? links[0])?.robloxUsername;
      if (!player) throw new LeagueError('not_linked', `<@${member.id}> hasn't linked a Roblox account yet.`);
    }
    if (!player) throw new LeagueError('bad_player', 'Pick a member or type a Roblox username.');
    const r = await league.ratePlayer({ player, stars: interaction.options.getNumber('stars', true), by: interaction.user.username });
    let msg = `${r.player} is now rated ${r.stars}★.`;
    if (r.team) msg += ` ${r.team.code} is at ${r.team.used}★ of ${r.team.cap}★${r.team.over ? ' (over the cap)' : ''}.`;
    return reply(msg);
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return reply(err.message);
  }
}

export async function handleCap(interaction, { league }) {
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  if (!isStaff(interaction)) return reply('Only league staff can change the cap.');
  try {
    const r = await league.setCap(interaction.options.getNumber('stars', true));
    return reply(`The star cap is now ${r.cap}★ per team.`);
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return reply(err.message);
  }
}

export async function handleTeam(interaction, { league }) {
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const sub = interaction.options.getSubcommand();
  const opt = (n) => interaction.options.getString(n);
  const roleNote = async (fn) => {
    try {
      return await fn();
    } catch (e) {
      return ` I couldn't update the Discord role (${e.message}); do it by hand.`;
    }
  };
  try {
    if (sub === 'add') {
      const t = await league.addTeam({ code: opt('code'), name: opt('name'), primary: opt('color'), secondary: opt('color2') });
      const note = await roleNote(async () => {
        const existing = interaction.guild.roles.cache.find((r) => r.name === t.name);
        if (existing) return ` Using the existing ${t.name} role.`;
        await interaction.guild.roles.create({ name: t.name, color: hex(t.primary), hoist: true, reason: `/team add by ${interaction.user.username}` });
        return ` Made the ${t.name} role.`;
      });
      return reply(`Added **${t.name}** (${t.code}).${note} Set an owner with /team-owner.`);
    }
    if (sub === 'edit') {
      const { before, after } = await league.editTeam({ team: opt('team'), name: opt('name'), primary: opt('color'), secondary: opt('color2'), logo: opt('logo') });
      const note = await roleNote(async () => {
        const role = interaction.guild.roles.cache.find((r) => r.name === before.name);
        if (!role) return '';
        await role.edit({ name: after.name, color: hex(after.primary), reason: `/team edit by ${interaction.user.username}` });
        return ' Updated its Discord role.';
      });
      return reply(`Updated **${after.name}** (${after.code}).${note}`);
    }
    if (sub === 'remove') {
      const t = await league.removeTeam({ team: opt('team') });
      return reply(`Removed **${t.name}**. Its history stays on the website; its Discord role was left alone, so delete it by hand if you want.`);
    }
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return reply(err.message);
  }
}
