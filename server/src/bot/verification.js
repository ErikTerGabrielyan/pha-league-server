// Our own Roblox verification, in place of Bloxlink's. Someone who links with /link has shown the account is theirs, so
// the bot can give the verified role and the nickname too. Off until staff run /verification on. FBL only: PHA has
// LINKED_ROLE_NAME and SET_NICKNAME. It never takes the verified role from anybody.
import { EmbedBuilder, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { config } from '../config.js';
import { linkChannels } from './link-channel.js';
import { isStaff } from './office-bot.js';
import { syncTeamRoles } from './team-roles.js';
import { theme } from './theme.js';

// A role with one of these is a staff role, and everybody who links would get it.
const POWERS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageMessages, P.ManageWebhooks, P.ManageNicknames, P.KickMembers, P.BanMembers, P.ModerateMembers, P.MentionEveryone];

/** Give somebody their Roblox name as nickname. Returns notes, for when it didn't work. */
export async function nameMember(guild, member, link, logger = console) {
  const me = guild.members.me;
  if (member.nickname === link.robloxUsername) return [];
  if (member.id === guild.ownerId) return ["Discord doesn't let bots rename the server owner"];
  if (me && member.roles.highest.position >= me.roles.highest.position) return ["Couldn't set your nickname (your role is above the bot's)"];
  try {
    await member.setNickname(link.robloxUsername, `${config.leagueShort} account link`);
    return [];
  } catch (e) {
    logger.warn('[bot] could not set nickname:', e.message);
    return ["Couldn't set your nickname"];
  }
}

/** The verified role on, and the unverified one off. Returns { notes, changed }. */
async function swapRoles(guild, member, { role, remove }, logger) {
  const out = { notes: [], changed: false };
  // The new role first: if that fails, they keep what they had.
  for (const [op, id] of [['add', role], ['remove', remove]]) {
    if (!id || member.roles.cache.has(id) === (op === 'add')) continue;
    const r = guild.roles.cache.get(id);
    if (!r && op === 'remove') continue;
    try {
      if (!r) throw new Error('the role was deleted');
      await member.roles[op](r, `${config.leagueShort} verification`);
      out.changed = true;
    } catch (e) {
      logger.warn(`[verification] could not ${op} role ${r?.name ?? id}: ${e.message}`);
      out.notes.push(r ? `Couldn't ${op === 'add' ? 'give' : 'take off'} the "${r.name}" role (staff: move the bot's role above it)` : 'The verified role is gone (staff: run /verification on again)');
      break;
    }
  }
  return out;
}

/** After /link, and for /myroles. Does nothing while verification is off. */
export async function verifyMember(guild, member, link, { settings, logger = console }) {
  const v = await settings?.verification();
  if (!v?.on || !guild || !member) return [];
  const { notes } = await swapRoles(guild, member, v, logger);
  if (v.nicknames && link.linkType === 'main') notes.push(...(await nameMember(guild, member, link, logger)));
  return notes;
}

/** Why this role can't be given to everybody who links, or null. */
function unfit(guild, role) {
  if (role.id === guild.id) return 'Everyone already has that role.';
  if (role.managed) return 'That role belongs to a bot or to Discord, so I can\'t give it out.';
  if (config.transactionRoleNames.includes(role.name) || role.permissions.any(POWERS)) return `**${role.name}** is a staff role, and everyone who links would get it. Pick another one.`;
  if (role.position >= guild.members.me.roles.highest.position) return `I can't reach **${role.name}**. In Server Settings, Roles, drag my role above it, then try again.`;
  return null;
}

/** What stands in the way, as { ok, text } like /check-setup. */
export function checkVerification(guild, v, cfg = config) {
  const out = [];
  const add = (ok, text) => out.push({ ok, text });
  const me = guild.members.me;
  const roles = [['Verified role', v.role], ['Role taken off', v.remove]].filter(([, id]) => id);
  if (!v.role) add(false, 'No verified role chosen');
  for (const [label, id] of roles) {
    const r = guild.roles.cache.get(id);
    if (!r) add(false, `${label}: it was deleted. Run /verification on again`);
    else add(r.position < me.roles.highest.position, r.position < me.roles.highest.position ? `${label}: ${r.name}` : `${label}: move my role above ${r.name}`);
  }
  if (!me.permissions.has(P.ManageRoles)) add(false, 'I need the Manage Roles permission');
  if (v.nicknames && !me.permissions.has(P.ManageNicknames)) add(false, 'I need the Manage Nicknames permission');
  // Somebody new has to reach #bot-commands before they have the role.
  const channels = linkChannels(guild, cfg);
  const fresh = guild.roles.cache.get(v.remove) ?? guild.roles.everyone;
  const open = channels.some((c) => c.permissionsFor(fresh)?.has([P.ViewChannel, P.UseApplicationCommands]));
  if (channels.length) add(open, open ? `New members can use /link in <#${channels[0].id}>` : `New members can't use <#${channels[0].id}> yet. Give ${fresh === guild.roles.everyone ? '@everyone' : `**${fresh.name}**`} View Channel and Use Application Commands there, or nobody new can link`);
  return out;
}

/** /verification, for staff */
export async function handleVerification(interaction, { settings, db, logger = console }) {
  const say = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return say(`Only ${config.transactionRoleNames.join(' or ')} can use /verification.`);
  const { guild, options } = interaction;
  const sub = options.getSubcommand();
  if (sub === 'off') {
    await settings.setVerification({ on: false });
    return say('Verification is off. `/link` still links accounts, but gives no verified role or nickname. Nobody loses a role.');
  }
  if (sub === 'catch-up') return catchUp(interaction, { settings, db, logger });
  if (sub === 'on') {
    const role = options.getRole('role', true), remove = options.getRole('remove');
    const why = unfit(guild, role) ?? (remove && (remove.id === role.id ? 'The two roles are the same.' : unfit(guild, remove)));
    if (why) return say(why);
    await settings.setVerification({ on: true, role: role.id, remove: remove?.id ?? '', nicknames: options.getBoolean('nicknames') ?? true });
  }
  const v = await settings.verification();
  const lines = [
    v.on ? `**On.** Linking with \`/link\` gives <@&${v.role}>${v.remove ? `, takes off <@&${v.remove}>` : ''}${v.nicknames ? ' and sets the nickname to their Roblox name' : ''}.` : '**Off.** `/link` gives no verified role or nickname.',
    ...(v.role ? ['', ...checkVerification(guild, v).map((x) => `${x.ok ? '✅' : '❌'} ${x.text}`)] : []),
    ...(sub === 'on' ? ['', 'Next: `/verification catch-up` gives the role to everyone who linked before.'] : []),
  ];
  return interaction.reply({ embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  VERIFICATION` }).setDescription(lines.join('\n')).setFooter({ text: theme.footer })], flags: MessageFlags.Ephemeral });
}

let busy = false;
/** The role for everyone who linked before this was on. Leaves nicknames alone. */
async function catchUp(interaction, { settings, db, logger }) {
  const say = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  const v = await settings.verification();
  if (!v.on) return say('Turn it on first with `/verification on`.');
  if (busy) return say('That is already running. Give it a minute.');
  busy = true;
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const n = { given: 0, had: 0, left: 0, failed: 0 };
    let note = '';
    for (const user of await db('account_links').distinct('discord_user_id').pluck('discord_user_id')) {
      let member;
      try {
        member = await interaction.guild.members.fetch({ user, force: true });
      } catch (e) {
        n[e.code === 10007 || e.code === 10013 ? 'left' : 'failed']++; // not in the server, or the account is gone
        continue;
      }
      const done = await swapRoles(interaction.guild, member, v, logger);
      note ||= done.notes[0] ?? '';
      n[done.notes.length ? 'failed' : done.changed ? 'given' : 'had']++;
    }
    return await interaction.editReply([
      `Done. **${n.given}** updated, **${n.had}** already had it.`,
      n.left && `${n.left} linked but ${n.left === 1 ? "isn't" : "aren't"} in this server.`,
      n.failed && `${n.failed} didn't work. ${note || 'Run it again in a minute.'}`,
    ].filter(Boolean).join('\n'));
  } finally {
    busy = false;
  }
}

/** /myroles: for somebody who linked before, such as after leaving and coming back. They can't get a new code. */
export async function handleMyRoles(interaction, { linking, league, settings, logger = console }) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const main = (await linking.getLinksByDiscord(interaction.user.id))[0];
  if (!main) {
    const c = linkChannels(interaction.guild)[0];
    return interaction.editReply(`You haven't linked a Roblox account yet. Press **Link Discord** in the ${config.leagueShort} Front Office on Roblox, then use \`/link\` with your code${c ? ` in <#${c.id}>` : ' here'}.`);
  }
  const notes = await verifyMember(interaction.guild, interaction.member, main, { settings, logger });
  if (league) notes.push(...(await syncTeamRoles(interaction.guild, { league, linking }, { robloxUserId: main.robloxUserId })).notes);
  return interaction.editReply([`You're linked as **${main.robloxUsername}**. ${notes.length ? 'Not everything worked:' : 'Your roles are up to date.'}`, ...notes.map((n) => `• ${n}`)].join('\n'));
}
