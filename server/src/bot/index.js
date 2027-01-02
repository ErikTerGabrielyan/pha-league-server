// Discord bot: /link, /whois, /unlink. Runs in the same process as the API and shares the database.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, Events, GatewayIntentBits, EmbedBuilder, MessageFlags, REST, Routes } from 'discord.js';
import { commandDefinitions, STAFF_LEAGUE_COMMANDS } from './commands.js';
import { config } from '../config.js';
import { LinkError } from '../linking.js';
import { theme, robloxHeadshot, profileUrl } from './theme.js';
import { leagueHandlers, leagueAutocomplete } from './league-commands.js';
import { watchResults, handleImportResults } from './results-watch.js';
import { deleteSeasonAutocomplete, handleDeleteSeason, handleDeleteSeasonButton, handleNewSeason, handleExportHistory } from './season-commands.js';
import { wireMedia } from '../media.js';
import { handleGm, handleGmButton, gmAutocomplete } from './gm-commands.js';
import { handleBackup, handleBackupButton, backupAutocomplete } from './backup-commands.js';
import { linkElsewhere } from './link-channel.js';
import { handleMyRoles, handleVerification, nameMember, verifyMember } from './verification.js';
import { handleCheckSetup } from './check-setup.js';
import { handlePosts, handleDraftPool } from './post-commands.js';
import { handleMoveBars, setUpBars } from './move-bars.js';
import { handleMedia, mediaAutocomplete } from './media-commands.js';
import { handleWriterButton, handleWriters, writerPosts } from './writer-commands.js';
import { BUILD_COMMANDS, handleSeasonBuild, handleSeasonButton } from './season-builder.js';
import { handleGameTimes, handleReminders, handleCheckinButton, reminderAutocomplete } from './reminder-commands.js';
import { createPortalBot } from './portal-commands.js';
import { createPlayBot } from './play-commands.js';
import { createAnalyticsBot } from './analytics-commands.js';
import { createTradeBlockBot } from './trade-block-commands.js';
import { createChannelGuard, handleChannelLock, watchChannels } from './channel-guard.js';
import { createSeasonDelete } from '../delete-season.js';
import { createSeasonSchedule } from '../season-schedule.js';
import { createReminders } from '../reminders.js';
import { handleDevlog, handleDevlogButton, handleDevlogText } from './devlog.js';
import { createSettings } from '../settings.js';
import { handleDraftTime } from './draft-time-commands.js';
import { handleStarVotes, mayRate } from './star-commands.js';
import { createSignups } from '../signups.js';
import { createHistory } from '../history.js';
import { createTeamLogos } from '../team-logos.js';
import { handleLogos } from './logo-commands.js';
import { createReveals } from '../owner-reveal.js';
import { handleOwnerReveal, handleRevealButton } from './owner-reveal-commands.js';
import { handleHistory } from './history-commands.js';
import { freeAgencyAutocomplete, handleFreeAgency, handleFreeAgencyButton, handleWaivers, wireFreeAgency } from './free-agency-commands.js';
import { handleSignups, handleSignupsButton } from './signup-commands.js';
import { handleWelcome, syncWelcomeOnStart } from './welcome.js';
import { handleGuides, refreshGuides } from './guides.js';
import { wireOfficeEvents, postPlainPick, handleOfferButton, handleSchedule, handleTeamOwner, handleRate, handleCap, handleTeam, isStaff } from './office-bot.js';

const ERROR_TITLES = {
  invalid_code: 'Code not recognised',
  expired_code: 'Code expired',
  rate_limited: 'Slow down',
  roblox_taken: 'Already linked elsewhere',
  discord_full: 'Link limit reached',
};

function errorEmbed(err) {
  return new EmbedBuilder()
    .setColor(err.code === 'rate_limited' ? theme.warning : theme.danger)
    .setAuthor({ name: `${theme.brand}  ·  ACCOUNT LINK` })
    .setTitle(ERROR_TITLES[err.code] ?? 'Could not link')
    .setDescription(err.message)
    .setFooter({ text: theme.footer });
}

async function applyMemberUpdates(interaction, link, league, logger, settings) {
  const notes = [];
  const member = interaction.member;
  if (!member || !interaction.guild) return notes;
  const guild = interaction.guild;

  const roleNames = [config.linkedRoleName];
  if (link.linkType === 'main') {
    // Someone already on a roster, or who owns a team, gets that team's role, not Free Agent.
    const teams = league ? await league.teamsOf(link).catch(() => []) : [];
    if (teams.length) roleNames.push(...teams.map((t) => t.name), config.signedRoleName);
    else roleNames.push(config.freeAgentRoleName);
  }
  for (const name of roleNames.filter(Boolean)) {
    const role = guild.roles.cache.find((r) => r.name === name);
    if (!role) {
      notes.push(`Role "${name}" doesn't exist yet`);
      continue;
    }
    if (member.roles.cache.has(role.id)) continue;
    try {
      await member.roles.add(role, `${config.leagueShort} account link`);
    } catch (e) {
      logger.warn(`[bot] could not add role ${name}:`, e.message);
      notes.push(`Couldn't give the "${name}" role (move the bot's role above it)`);
    }
  }

  if (config.setNickname && link.linkType === 'main') notes.push(...(await nameMember(guild, member, link, logger)));
  notes.push(...(await verifyMember(guild, member, link, { settings, logger })));
  return notes;
}

async function staffLog(client, text) {
  if (!config.logChannelId) return;
  try {
    const ch = await client.channels.fetch(config.logChannelId);
    if (ch?.isTextBased()) await ch.send({ content: text, allowedMentions: { parse: [] } });
  } catch {
    /* logging must never break linking */
  }
}

/** /link CODE: show whose code it is. Nothing is linked until they say the account is theirs. */
export async function handleLink(interaction, linking) {
  const go = linkElsewhere(interaction);
  if (go) {
    return interaction.reply({
      content: `Use \`/link\` in <#${go.id}>. Your code still works there. Never share it with anyone.`,
      flags: MessageFlags.Ephemeral,
    });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const who = await linking.checkCode({ discordUserId: interaction.user.id, code: interaction.options.getString('code', true) });
    const headshot = await robloxHeadshot(who.robloxUserId);
    const embed = new EmbedBuilder()
      .setColor(theme.accent)
      .setAuthor({ name: `${theme.brand}  ·  ACCOUNT LINK` })
      .setTitle('Is this your Roblox account?')
      .setDescription(
        `**[${who.robloxUsername}](${profileUrl(who.robloxUserId)})**\n` +
          (who.linkType === 'alt' ? 'It will be linked as your **alt**.\n' : '') +
          'Only say yes if you got this code yourself, in the game. Never use a code someone sent you, and never give out or share yours.'
      )
      .setFooter({ text: theme.footer });
    if (headshot) embed.setThumbnail(headshot);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`link:yes:${who.code}`).setLabel("Yes, it's mine").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('link:no').setLabel('Not mine').setStyle(ButtonStyle.Secondary)
    );
    await interaction.editReply({ embeds: [embed], components: [row] });
  } catch (err) {
    if (err instanceof LinkError) return interaction.editReply({ embeds: [errorEmbed(err)] });
    throw err;
  }
}

export async function handleLinkButton(interaction, linking, league, logger, settings = null) {
  if (interaction.customId === 'link:no') return interaction.update({ content: 'Nothing was linked.', embeds: [], components: [] });
  await interaction.deferUpdate();
  try {
    const { link, alreadyLinked } = await linking.redeemCode({
      discordUserId: interaction.user.id,
      discordUsername: interaction.user.username,
      code: interaction.customId.split(':')[2],
    });
    const [notes, headshot] = await Promise.all([
      alreadyLinked ? [] : applyMemberUpdates(interaction, link, league, logger, settings),
      robloxHeadshot(link.robloxUserId),
    ]);
    const embed = new EmbedBuilder()
      .setColor(theme.success)
      .setAuthor({ name: `${theme.brand}  ·  ACCOUNT LINK` })
      .setTitle(alreadyLinked ? 'Already linked' : link.linkType === 'alt' ? 'Alt account linked' : "You're linked")
      .setDescription(
        `**[${link.robloxUsername}](${profileUrl(link.robloxUserId)})** is now tied to your Discord.\n` +
          (link.linkType === 'alt'
            ? 'This is your **alt**. It plays for your main\'s team and its stats count for your main.'
            : 'Head back into the game, your front office will update in a few seconds.')
      )
      .addFields(
        { name: 'Roblox ID', value: `\`${link.robloxUserId}\``, inline: true },
        { name: 'Type', value: link.linkType === 'alt' ? 'Alt' : 'Main', inline: true }
      )
      .setFooter({ text: theme.footer })
      .setTimestamp(new Date(link.linkedAt));
    if (headshot) embed.setThumbnail(headshot);
    if (notes.length) embed.addFields({ name: 'Heads up', value: notes.map((n) => `• ${n}`).join('\n') });
    await interaction.editReply({ embeds: [embed], components: [] });
    if (!alreadyLinked) {
      await staffLog(interaction.client, `🔗 <@${interaction.user.id}> linked **${link.robloxUsername}** (\`${link.robloxUserId}\`, ${link.linkType})`);
    }
  } catch (err) {
    if (err instanceof LinkError) return interaction.editReply({ embeds: [errorEmbed(err)], components: [] });
    throw err;
  }
}

async function handleWhois(interaction, linking) {
  const user = interaction.options.getUser('member') ?? interaction.user;
  const links = await linking.getLinksByDiscord(user.id);
  if (links.length === 0) {
    return interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(theme.muted)
          .setAuthor({ name: `${theme.brand}  ·  PLAYER LOOKUP` })
          .setDescription(`<@${user.id}> hasn't linked a Roblox account yet.`),
      ],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }
  const headshot = await robloxHeadshot(links[0].robloxUserId);
  const embed = new EmbedBuilder()
    .setColor(theme.accent)
    .setAuthor({ name: `${theme.brand}  ·  PLAYER LOOKUP` })
    .setTitle(links[0].robloxUsername)
    .setURL(profileUrl(links[0].robloxUserId))
    .setDescription(
      links
        .map((l) => `${l.linkType === 'main' ? '**MAIN**' : '`ALT`'}  [${l.robloxUsername}](${profileUrl(l.robloxUserId)})  ·  linked <t:${Math.floor(l.linkedAt / 1000)}:R>`)
        .join('\n')
    )
    .setFooter({ text: theme.footer });
  if (headshot) embed.setThumbnail(headshot);
  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleUnlink(interaction, linking) {
  const robloxId = interaction.options.getString('roblox_id');
  const member = interaction.options.getUser('member');
  if (!robloxId && !member) {
    return interaction.reply({ content: 'Give a `roblox_id` or a `member`.', flags: MessageFlags.Ephemeral });
  }
  const targets = robloxId ? [robloxId] : (await linking.getLinksByDiscord(member.id)).map((l) => l.robloxUserId);
  if (targets.length === 0) {
    return interaction.reply({ content: 'Nothing to unlink.', flags: MessageFlags.Ephemeral });
  }
  const removed = [];
  for (const id of targets) {
    try {
      removed.push(await linking.unlink({ robloxUserId: id, actor: `admin:${interaction.user.id}` }));
    } catch (err) {
      if (!(err instanceof LinkError)) throw err;
    }
  }
  if (removed.length === 0) {
    return interaction.reply({ content: 'That Roblox account is not linked.', flags: MessageFlags.Ephemeral });
  }
  const text = removed.map((l) => `**${l.robloxUsername}** (\`${l.robloxUserId}\`) from <@${l.discordUserId}>`).join('\n');
  await staffLog(interaction.client, `✂️ <@${interaction.user.id}> unlinked ${text}`);
  return interaction.reply({
    embeds: [
      new EmbedBuilder()
        .setColor(theme.warning)
        .setAuthor({ name: `${theme.brand}  ·  STAFF` })
        .setTitle('Unlinked')
        .setDescription(text),
    ],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

/** Make a Discord role for any active team that doesn't have one yet (named exactly like the team). */
async function ensureTeamRoles(client, league, logger) {
  if (!config.discordGuildId || !config.createTeamRoles) return;
  try {
    const guild = await client.guilds.fetch(config.discordGuildId);
    await guild.roles.fetch();
    for (const t of await league.listTeams()) {
      if (guild.roles.cache.some((r) => r.name === t.name)) continue;
      const color = Number.parseInt(String(t.primary ?? '').replace('#', ''), 16);
      await guild.roles.create({ name: t.name, color: Number.isFinite(color) ? color : undefined, hoist: true, reason: 'Team role for the league' });
      logger.log(`[bot] made the ${t.name} role`);
    }
  } catch (e) {
    logger.warn(`[bot] could not make team roles: ${e.message}`);
  }
}

export async function startBot({ linking, league, db, office, backups = null, media = null, desk = null, writers = null, stars = null, draftTimes = null, portal = null, block = null, analytics = null, play = null, settings = db ? createSettings(db) : null, logger = console, readMessages = config.resultsChannelIds.length > 0 || config.readMessages }) {
  const guard = settings ? createChannelGuard({ settings, logger }) : null;
  const seasonDelete = db && league ? createSeasonDelete({ db, league, backups }) : null;
  const seasonSchedule = db && league && office && settings ? createSeasonSchedule({ db, league, office, settings }) : null;
  if (stars && league) stars.connect((id) => mayRate(client, league, id));
  const logos = db && league && office && settings ? createTeamLogos({ db, league, office, settings, logger }) : null;
  const reveals = db && league && office && media && settings ? createReveals({ db, league, office, media, settings, logger }) : null;
  const reminders = db && league && linking && settings ? createReminders({ db, league, linking, settings, media, featured: desk?.featured, logger }) : null;
  // Reading result posts needs message intents; only ask for them when a results channel is set,
  // because Discord refuses the login if "Message Content Intent" isn't switched on for the bot.
  const intents = [GatewayIntentBits.Guilds];
  if (readMessages || config.lockPostChannels) intents.push(GatewayIntentBits.GuildMessages); // not one Discord has to approve
  if (readMessages) intents.push(GatewayIntentBits.MessageContent);
  const client = new Client({ intents });
  if (league && readMessages) watchResults(client, league, logger, (r) => office?.announceFinal(r, { source: 'post' }));

  if (guard) watchChannels(client, guard, logger);

  let portalBot = null; // set once the bot is logged in
  let blockBot = null;
  const playBot = play && league ? createPlayBot({ play, league, linking }) : null;
  const analyticsBot = analytics ? createAnalyticsBot({ ...analytics, logger }) : null;

  // Keep the slash commands in step with this version on every start (server commands update instantly).
  const registerCommands = async (c) => {
    if (config.discordGuildId && config.registerCommandsOnStart) {
      try {
        const rest = new REST().setToken(config.discordToken);
        const data = await rest.put(Routes.applicationGuildCommands(c.user.id, config.discordGuildId), { body: commandDefinitions });
        logger.log(`[bot] registered ${data.length} slash commands`);
      } catch (e) {
        logger.warn(`[bot] could not register slash commands: ${e.message}`);
      }
    }
  };
  client.once(Events.ClientReady, async (c) => {
    logger.log(`[bot] logged in as ${c.user.tag}`);
    await registerCommands(c);
    if (db) await syncWelcomeOnStart(c, db, logger);
    if (settings && config.leagueShort === 'FBL') {
      const home = await c.guilds.fetch(config.discordGuildId).catch(() => null);
      if (home) await refreshGuides(home, { settings, logger });
    }
    if (league) await ensureTeamRoles(c, league, logger);
  });

  // Added to the league's Discord while already running: Discord refused the commands at start, so send them now.
  client.on(Events.GuildCreate, (guild) => {
    if (guild.id === config.discordGuildId) registerCommands(guild.client);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    // One league, one Discord server. Anywhere else this bot was added, it must not touch the league (DM buttons are fine).
    if (config.discordGuildId && interaction.guildId && interaction.guildId !== config.discordGuildId) {
      if (interaction.isAutocomplete()) return interaction.respond([]).catch(() => {});
      return interaction.reply({ content: `This bot only works in the ${config.leagueName} server.`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    if (interaction.isAutocomplete()) {
      try {
        const field = interaction.options.getFocused(true).name;
        if (interaction.commandName === 'analytics' && analyticsBot) await analyticsBot.autocomplete(interaction);
        else if (interaction.commandName === 'backup') await backupAutocomplete(interaction, { backups });
        else if (office && interaction.commandName === 'media') await mediaAutocomplete(interaction, { office, league });
        else if (office && interaction.commandName === 'reminders') await reminderAutocomplete(interaction, { office, league, db });
        else if (interaction.commandName === 'delete-season') await deleteSeasonAutocomplete(interaction, { seasonDelete });
        else if (interaction.commandName === 'waivers' && office) await freeAgencyAutocomplete(interaction, { office });
        else if (interaction.commandName === 'portal') await portalBot?.autocomplete(interaction);
        else if (interaction.commandName === 'trade-block') await blockBot?.autocomplete(interaction);
        else if (office && (['gm', 'lfp'].includes(interaction.commandName) || field === 'game')) await gmAutocomplete(interaction, { office, league, linking });
        else if (league) await leagueAutocomplete(interaction, { league });
      } catch (err) {
        logger.warn('[bot] autocomplete failed', err.message);
      }
      return;
    }
    if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith('offer:') && office) {
      try {
        return await handleOfferButton(interaction, { office, linking });
      } catch (err) {
        logger.error('[bot] offer button failed', err);
        return interaction.reply({ content: 'Something went wrong. Try again in the Front Office.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
    if ((interaction.isButton() && /^(gm|backup):/.test(interaction.customId)) || (interaction.isStringSelectMenu() && interaction.customId.startsWith('gm:'))) {
      try {
        return interaction.customId.startsWith('gm:') ? await handleGmButton(interaction, { office, linking, logos }) : await handleBackupButton(interaction, { backups });
      } catch (err) {
        logger.error('[bot] button failed', err);
        return interaction.reply({ content: 'Something went wrong on the league server. Try again in a minute.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
    if (interaction.isButton() && interaction.customId.startsWith('link:')) {
      return handleLinkButton(interaction, linking, league, logger, settings).catch((err) => {
        logger.error('[bot] link button failed', err);
        return interaction.followUp({ content: 'Something went wrong on the league server. Try again in a minute.', flags: MessageFlags.Ephemeral }).catch(() => {});
      });
    }
    if (interaction.isButton() && interaction.customId.startsWith('writer:') && writers) {
      return handleWriterButton(interaction, { writers }).catch((err) => {
        logger.error('[bot] writer button failed', err);
        const sorry = { content: 'Something went wrong on the league server. Try again in a minute.', flags: MessageFlags.Ephemeral };
        return (interaction.deferred || interaction.replied ? interaction.followUp(sorry) : interaction.reply(sorry)).catch(() => {});
      });
    }
    if (interaction.isButton() && interaction.customId.startsWith('fa:') && office) {
      return handleFreeAgencyButton(interaction, { office }).catch((err) => logger.error('[bot] free agency button failed', err));
    }
    if (interaction.isButton() && interaction.customId.startsWith('signups:') && settings && league) {
      return handleSignupsButton(interaction, { signups: createSignups({ db, settings }), settings, league }).catch((err) => {
        logger.error('[bot] signups button failed', err);
        const sorry = { content: 'Something went wrong on the league server. Try again in a minute.', flags: MessageFlags.Ephemeral };
        return (interaction.deferred || interaction.replied ? interaction.followUp(sorry) : interaction.reply(sorry)).catch(() => {});
      });
    }
    if (interaction.isButton() && interaction.customId.startsWith('delseason:') && seasonDelete) {
      return handleDeleteSeasonButton(interaction, { seasonDelete, portal, block }).catch((err) => logger.error('[bot] delete season button failed', err));
    }
    if (interaction.isButton() && interaction.customId.startsWith('reveal:') && reveals) {
      return handleRevealButton(interaction, { reveals, league, linking, logger }).catch((err) => logger.error('[bot] owner reveal button failed', err));
    }
    const posts = interaction.isButton() && interaction.customId.startsWith('portal:') ? portalBot : (interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith('block:') ? blockBot : interaction.isButton() && interaction.customId.startsWith('play:') ? playBot : null;
    if (posts) {
      try {
        return await posts.buttons(interaction);
      } catch (err) {
        logger.error('[bot] post button failed', err);
        const sorry = { content: 'Something went wrong on the league server. Try again in a minute.', flags: MessageFlags.Ephemeral };
        return (interaction.deferred || interaction.replied ? interaction.followUp(sorry) : interaction.reply(sorry)).catch(() => {});
      }
    }
    if (interaction.isButton() && /^(season|checkin):/.test(interaction.customId) && seasonSchedule && reminders) {
      try {
        return interaction.customId.startsWith('season:') ? await handleSeasonButton(interaction, { seasonSchedule, league }) : await handleCheckinButton(interaction, { reminders });
      } catch (err) {
        logger.error('[bot] button failed', err);
        const sorry = { content: 'Something went wrong on the league server. Try again in a minute.', flags: MessageFlags.Ephemeral };
        return (interaction.deferred || interaction.replied ? interaction.followUp(sorry) : interaction.reply(sorry)).catch(() => {});
      }
    }
    if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith('devlog:') && settings) {
      try {
        return interaction.isButton() ? await handleDevlogButton(interaction, { settings }) : await handleDevlogText(interaction, { settings });
      } catch (err) {
        logger.error('[bot] dev log failed', err);
        return interaction.reply({ content: `That didn't work: ${err.message}`, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
    if (!interaction.isChatInputCommand()) return;
    if (config.staffRunLeague && STAFF_LEAGUE_COMMANDS.includes(interaction.commandName) && !isStaff(interaction)) {
      return interaction.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can use /${interaction.commandName}.`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    try {
      if (interaction.commandName === 'channel-lock' && guard) return await handleChannelLock(interaction, { guard });
      if (interaction.commandName === 'link') return await handleLink(interaction, linking);
      if (interaction.commandName === 'whois') return await handleWhois(interaction, linking);
      if (interaction.commandName === 'unlink') return await handleUnlink(interaction, linking);
      if (interaction.commandName === 'myroles') return await handleMyRoles(interaction, { linking, league, settings, logger });
      if (interaction.commandName === 'verification' && settings) return await handleVerification(interaction, { settings, db, logger });
      if (interaction.commandName === 'import-results' && league) return await handleImportResults(interaction, { league, onFinal: (r) => office?.announceFinal(r, { source: 'post', backfill: true }) });
      if (interaction.commandName === 'new-season' && league) return await handleNewSeason(interaction, { league, linking });
      if (interaction.commandName === 'delete-season' && seasonDelete) return await handleDeleteSeason(interaction, { seasonDelete });
      if (interaction.commandName === 'schedule' && seasonSchedule && BUILD_COMMANDS.includes(interaction.options.getSubcommand())) return await handleSeasonBuild(interaction, { seasonSchedule, league });
      if (interaction.commandName === 'star-votes' && stars) return await handleStarVotes(interaction, { stars, league });
      if (interaction.commandName === 'draft-time' && draftTimes) return await handleDraftTime(interaction, { draftTimes });
      if (interaction.commandName === 'game-times' && reminders) return await handleGameTimes(interaction, { reminders, settings });
      if (interaction.commandName === 'reminders' && reminders) return await handleReminders(interaction, { reminders, settings });
      if (['lft', 'lfp'].includes(interaction.commandName) && portalBot) return await portalBot.command(interaction);
      if (['pickems', 'leaderboard', 'fantasy', 'play-setup'].includes(interaction.commandName) && playBot) return await playBot.command(interaction);
      if (interaction.commandName === 'analytics' && analyticsBot) return await analyticsBot.command(interaction);
      if (interaction.commandName === 'portal' && portalBot) return await portalBot.staff(interaction);
      if (interaction.commandName === 'trade-block' && blockBot) return await blockBot.command(interaction);
      if (interaction.commandName === 'schedule' && office) return await handleSchedule(interaction, { office, league, guard, settings });
      if (interaction.commandName === 'team') return await handleTeam(interaction, { league });
      if (interaction.commandName === 'logos' && league && settings) return await handleLogos(interaction, { logos, league, settings });
      if (interaction.commandName === 'rate') return await handleRate(interaction, { league, linking });
      if (interaction.commandName === 'gm' && office) return await handleGm(interaction, { office, league, linking, logos });
      if (interaction.commandName === 'backup') return await handleBackup(interaction, { backups });
      if (interaction.commandName === 'check-setup' && league) return await handleCheckSetup(interaction, { league, settings });
      if (interaction.commandName === 'posts' && settings) return await handlePosts(interaction, { settings, media, db });
      if (interaction.commandName === 'move-bars' && settings && league) return await handleMoveBars(interaction, { settings, media, league, linking });
      if (interaction.commandName === 'media' && settings) return await handleMedia(interaction, { desk, settings });
      if (interaction.commandName === 'writers' && settings) return await handleWriters(interaction, { writers, settings });
      if (interaction.commandName === 'draft-pool' && settings) return await handleDraftPool(interaction, { settings });
      if (interaction.commandName === 'signups' && settings && league) return await handleSignups(interaction, { signups: createSignups({ db, settings }), settings, league, db });
      if (interaction.commandName === 'free-agency' && office) return await handleFreeAgency(interaction, { office });
      if (interaction.commandName === 'waivers' && office) return await handleWaivers(interaction, { office, league });
      if (interaction.commandName === 'history' && league && db) return await handleHistory(interaction, { history: createHistory({ db, league }) });
      if (interaction.commandName === 'devlog' && settings) return await handleDevlog(interaction, { settings });
      if (interaction.commandName === 'cap') {
        await handleCap(interaction, { league });
        return void office?.sweepOffers(); // some offers may fit now, or no longer
      }
      if (interaction.commandName === 'team-owner' && office) return await handleTeamOwner(interaction, { office, league, linking });
      if (interaction.commandName === 'owner-reveal') return await handleOwnerReveal(interaction, { reveals, linking });
      if (interaction.commandName === 'welcome' && settings && config.leagueShort === 'FBL') return await handleGuides(interaction, { settings });
      if (interaction.commandName === 'welcome' && db) return await handleWelcome(interaction, { db });
      if (interaction.commandName === 'export-history') return await handleExportHistory(interaction);
      const leagueHandler = league && leagueHandlers[interaction.commandName];
      if (leagueHandler) {
        await leagueHandler(interaction, { linking, league, media, settings, guard, office });
        office?.announce('transaction', { kind: 'staff' }); // posted already; the Transfer Portal and trade block still have to look
        return;
      }
    } catch (err) {
      logger.error(`[bot] /${interaction.commandName} failed`, err);
      const payload = { content: 'Something went wrong on the league server. Try again in a minute.', embeds: [] };
      try {
        if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
        else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      } catch {
        /* interaction may have expired */
      }
    }
  });

  try {
    await client.login(config.discordToken);
  } catch (err) {
    // "Message Content Intent" is off in the Developer Portal: run without reading posts instead of not at all.
    if (!readMessages || !/disallowed intents/i.test(err.message)) throw err;
    logger.warn('[bot] Message Content Intent is off for this bot, so it can\'t read result posts. Turn it on in the Developer Portal (Bot page) and restart.');
    await client.destroy();
    return startBot({ linking, league, db, office, backups, media, desk, writers, stars, draftTimes, portal, block, analytics, play, settings, logger, readMessages: false });
  }
  if (office) wireOfficeEvents(client, { office, league, linking, settings: media ? settings : null, media, logos, gameTimes: async () => (settings ? (await settings.gameTimes()).channel : ''), logger });
  if (office) wireFreeAgency(client, { office, league, linking, logger });
  if (media) wireMedia(client, { office, league, db, logger, media, settings, desk, plainPick: (ev) => postPlainPick(client, ev, { media, settings, logger }) });
  desk?.start(client);
  writers?.start(client, writerPosts(client, writers));
  if (portal && media && office) portalBot = createPortalBot({ client, portal, office, linking, media, logger });
  if (block && media && office) blockBot = createTradeBlockBot({ client, block, office, linking, media, logger });
  const barsReady = (c) => setUpBars(c, { settings, media, league, logger });
  if (client.isReady()) barsReady(client);
  else client.once(Events.ClientReady, barsReady);
  reminders?.start(client, { office });
  seasonSchedule?.start({ logger });
  return client;
}
