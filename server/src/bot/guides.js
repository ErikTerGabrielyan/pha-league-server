// The FBL League Office's two posts about itself: the welcome guide (#things-to-know) and how to link (#bot-commands).
// Staff post them with /welcome post. The bot remembers each message, edits it when they post again, and refreshes it
// on every start, so a changed text or banner needs no new post. PHA keeps its own message in welcome.js.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, PermissionFlagsBits as P, SeparatorBuilder, TextDisplayBuilder } from 'discord.js';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { linkChannels, plain } from './link-channel.js';
import { isStaff } from './office-bot.js';

export const HUB_URL = 'https://www.roblox.com/games/105629288163081/FBL-Hub';
const YELLOW = 0xfbe40b;
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const NEEDS = [['View Channel', P.ViewChannel], ['Send Messages', P.SendMessages], ['Embed Links', P.EmbedLinks], ['Attach Files', P.AttachFiles], ['Read Message History', P.ReadMessageHistory]];
const KEY = (guildId, kind) => `guide_message:${guildId}:${kind}`;
const byName = (guild, name) => guild?.channels?.cache?.find((c) => TEXT.includes(c.type) && plain(c.name) === name) ?? null;

/** What the texts need to point at: channels as links where they exist, and commands people can tap. */
export function pointers(guild, commands = null, cfg = config) {
  const all = guild?.channels?.cache;
  const ref = (channel, name) => (channel ? `<#${channel.id}>` : `**#${name}**`);
  const ids = new Map([...(commands?.values?.() ?? [])].map((c) => [c.name, c.id]));
  const byId = (id) => (id ? all?.get(id) : null);
  return {
    hub: cfg.gameUrl || HUB_URL,
    minutes: Math.round(cfg.codeTtlSeconds / 60),
    alts: cfg.maxAltsPerDiscord,
    help: cfg.helpChannelId ? `ask in <#${cfg.helpChannelId}>` : 'ask a staff member',
    cmd: (full) => (ids.has(full.split(' ')[0]) ? `</${full}:${ids.get(full.split(' ')[0])}>` : `\`/${full}\``),
    bot: ref(linkChannels(guild, cfg)[0], 'bot-commands'),
    guide: ref(byName(guild, 'things-to-know'), 'things-to-know'),
    transactions: ref(byId(cfg.transactionsChannelId), 'transactions'),
    schedule: ref(byId(cfg.scheduleChannelId), 'schedule'),
    games: ref(byId(cfg.resultsChannelIds[0]), 'league-games'),
    lft: ref(byName(guild, 'looking-for-team'), 'looking-for-team'),
    lfp: ref(byName(guild, 'looking-for-players'), 'looking-for-players'),
    block: ref(byName(guild, 'trade-block'), 'trade-block'),
  };
}

const playerCommands = (t) => [
  `${t.cmd('whois')}  See which Roblox account you or someone else linked`,
  `${t.cmd('roster')}  A team's players and star cap`,
  `${t.cmd('schedule list')}  Upcoming games`,
  `${t.cmd('trade-block list')}  Players that teams are open to trading`,
  `${t.cmd('lft')}  Free agents: tell teams you're looking for one. It goes up in ${t.lft}, once a week`,
].join('\n');

export const GUIDES = {
  guide: {
    label: 'Welcome guide', channel: 'things-to-know', banner: 'welcome.jpg',
    alt: 'Welcome to the FBL: players from all six teams around the league logo',
    sections: (t) => [
      `# Hi, I'm the FBL League Office\nI'm the league's bot. I link your Discord to your Roblox account, run signings, trades and the schedule, and keep this server up to date.`,
      [
        '## Join the league',
        `1️⃣  **Open the [FBL Front Office](${t.hub})**\nIt's our game on Roblox where everyone signs up, not only team owners. It also has the teams, stats, schedule and rules.`,
        `2️⃣  **Link your Discord**\nPress **Link Discord** in the Front Office, then use ${t.cmd('link')} with your code in ${t.bot}. The full steps are there.`,
        `3️⃣  **Sign up for the season**\nWhile signups are open, fill in the **Sign up** page in the Front Office and pick your position. That puts you on the list teams draft from.`,
        `4️⃣  **Get on a team**\nGet drafted, or accept a contract offer. I send offers by DM, so allow DMs from this server. Your team role is added by itself.`,
      ].join('\n'),
      [
        '## Where to look',
        `**${t.transactions}**  Every signing, trade, draft pick and release`,
        `**${t.schedule}**  New games and changed times`,
        `**${t.games}**  Final scores and stats from the arena`,
      ].join('\n'),
      `## Commands for everyone\nUse these in ${t.bot}.\n${t.cmd('link')}  Link your Roblox account\n${playerCommands(t)}`,
      [
        '## Commands for owners and coaches',
        `These work in ${t.bot} too, and most are also in the Front Office.`,
        `${t.cmd('gm sign')}  Offer a free agent a contract`,
        `${t.cmd('gm claim')}  Claim a player who joined after the draft`,
        `${t.cmd('gm trade')}  Offer another team a trade`,
        `${t.cmd('gm offers')}  Answer or take back offers`,
        `${t.cmd('gm release')}  Release a player`,
        `${t.cmd('gm game')}  Ask another team for a game`,
        `${t.cmd('gm move')}  Offer a new time, or ask to postpone`,
        `${t.cmd('gm jersey')}  Pick an alternate for a primetime game`,
        `${t.cmd('gm team')}  Ask for a new team name, colors or logo`,
        `${t.cmd('lfp')}  Post in ${t.lfp} that you need players, once a day`,
        `${t.cmd('trade-block add')}  List one of your players in ${t.block}`,
      ].join('\n'),
      `🔒  **Never share your link code with anyone.**\n❓  Stuck? ${t.help[0].toUpperCase()}${t.help.slice(1)}.`,
    ],
  },
  linking: {
    label: 'How to link', channel: 'bot-commands', banner: 'link.jpg',
    alt: 'Link your Discord: two FBL players next to a hidden six-character code',
    sections: (t) => [
      `# Link your Discord\nLink once, and you can sign up for the season, get offers from teams and get your team role. It takes about a minute.`,
      [
        `1️⃣  **Join the [FBL Front Office](${t.hub})** on Roblox. It's for everyone, not only team owners.`,
        `2️⃣  **Press Link Discord** at the top of the screen. A card shows your code, 6 letters and numbers.`,
        `3️⃣  **Come back to this channel**, type ${t.cmd('link')}, enter your code and send it. Only you can see my reply.`,
        `4️⃣  **Check the account I show you.** If it's yours, press **Yes, it's mine**.`,
        `5️⃣  **Go back to the Front Office.** It shows you're linked a few seconds later. If signups are open, fill in the **Sign up** page next.`,
      ].join('\n'),
      `🔒  **Never give out or share your code**, and never use one somebody sent you. Your code works once and disappears for good after you link.`,
      [
        '### If something goes wrong',
        `**Code ran out?** It lasts ${t.minutes} minutes. Press **New code** in the Front Office.`,
        ...(t.alts > 0 ? [`**Have an alt?** You can link ${t.alts === 1 ? 'one' : t.alts}. Link your main first, then do the same steps on your alt with this Discord account. Sign up on your main.`] : []),
        `**Linked the wrong account, or still stuck?** ${t.help[0].toUpperCase()}${t.help.slice(1)}.`,
      ].join('\n'),
      `## Other commands you can use here\n${playerCommands(t)}\n\nOwners and coaches: your commands are in ${t.guide}.`,
    ],
  },
};

/** The whole message, for sending or editing. */
export function buildGuide(kind, t) {
  const g = GUIDES[kind];
  const box = new ContainerBuilder().setAccentColor(YELLOW).addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${g.banner}`).setDescription(g.alt)));
  g.sections(t).forEach((text, i) => {
    if (i) box.addSeparatorComponents(new SeparatorBuilder());
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  });
  box.addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(t.hub).setLabel('Open the FBL Front Office')));
  return { components: [box], files: [{ attachment: fileURLToPath(new URL(`../../media/assets/guides/${g.banner}`, import.meta.url)), name: g.banner }], allowedMentions: { parse: [] } };
}

async function payload(kind, guild) {
  const commands = await guild.commands.fetch().catch(() => null); // without them the commands are plain text
  return buildGuide(kind, pointers(guild, commands));
}

/** The message posted earlier, or null if there is none or it was deleted. Any other trouble throws, so nothing is posted twice. */
async function posted(settings, guild, kind) {
  const ref = await settings.get(KEY(guild.id, kind));
  if (!ref) return null;
  try {
    const channel = await guild.channels.fetch(ref.channelId);
    return channel ? await channel.messages.fetch(ref.messageId) : null;
  } catch (err) {
    if (err.code === 10003 || err.code === 10008) return null; // unknown channel, unknown message
    throw err;
  }
}

const edit = (message, body) => message.edit({ ...body, attachments: [], flags: MessageFlags.IsComponentsV2 });

/** Post a guide, or edit the one that's already in that channel. Returns { message, action, pinned }. */
export async function postGuide(kind, channel, { settings }) {
  const old = await posted(settings, channel.guild, kind);
  const body = await payload(kind, channel.guild);
  const here = old?.channelId === channel.id;
  const message = here ? await edit(old, body) : await channel.send({ ...body, flags: MessageFlags.IsComponentsV2 });
  if (!here) await settings.set(KEY(channel.guild.id, kind), { channelId: channel.id, messageId: message.id });
  const pinned = message.pinned || (await message.pin().then(() => true, () => false));
  return { message, action: here ? 'updated' : 'posted', pinned, left: old && !here ? old : null };
}

/** On start: bring posts that are already up in line with this version. Never posts a new one, and never throws. */
export async function refreshGuides(guild, { settings, logger = console }) {
  for (const kind of Object.keys(GUIDES)) {
    try {
      const old = await posted(settings, guild, kind);
      if (old) await edit(old, await payload(kind, guild));
    } catch (err) {
      logger.warn(`[bot] could not refresh the ${GUIDES[kind].label} post: ${err.message}`);
    }
  }
}

export async function handleGuides(interaction, { settings }) {
  const say = (content) => interaction.editReply({ content, allowedMentions: { parse: [] } });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!isStaff(interaction)) return say(`Only ${config.transactionRoleNames.join(' or ')} can do that.`);
  const kind = interaction.options.getString('which', true);
  const g = GUIDES[kind];
  const guild = interaction.guild;
  if (interaction.options.getSubcommand() === 'preview') return interaction.editReply({ ...(await payload(kind, guild)), flags: MessageFlags.IsComponentsV2 });
  const channel = interaction.options.getChannel('channel') ?? (kind === 'linking' ? linkChannels(guild)[0] : null) ?? byName(guild, g.channel);
  if (!channel) return say(`I can't see a #${g.channel} channel. Pick one in the \`channel\` box.`);
  const perms = channel.permissionsFor(guild.members.me);
  const lacks = NEEDS.filter(([, bit]) => !perms?.has(bit)).map(([name]) => name);
  if (lacks.length) return say(`I need ${lacks.join(', ')} in <#${channel.id}>. Nothing was posted.`);
  try {
    const { message, action, pinned, left } = await postGuide(kind, channel, { settings });
    return say(`${g.label} ${action} in <#${channel.id}>: ${message.url}${pinned ? '' : "\nI couldn't pin it. Right-click the post and choose Pin Message, or give me Pin Messages there and use this again."}${left ? `\nThe old one is still up: ${left.url}` : ''}`);
  } catch (err) {
    return say(`That didn't work in <#${channel.id}>: ${err.message}`);
  }
}
