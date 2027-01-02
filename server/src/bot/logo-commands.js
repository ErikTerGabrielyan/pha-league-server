// /gm logo, where an owner picks the team's logo, and /logos, where staff open that up and finish approved ones.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { theme } from './theme.js';
import { FILE_NEEDS } from './check-setup.js';
import { isStaff } from './office-bot.js';

const row = (...c) => new ActionRowBuilder().addComponents(...c);
const sendButton = (id) => row(new ButtonBuilder().setCustomId(id).setLabel('Send to league staff').setStyle(ButtonStyle.Success));
const asFile = (image, name = 'logo.png') => ({ attachment: image, name });
const WAITS = 'Nothing changes until league staff approve it.';

/** What to show an owner (or staff, for any team): the designs and a menu, or the picture they attached. */
async function picker(logos, { team, name, attachment, actor }) {
  await logos.onlyOwner(team, actor);
  if (attachment) {
    const { id, image } = await logos.upload({ team, attachment, by: actor.discordUserId });
    return { content: `This is how your logo for **${name}** would look. A PNG with a clear background looks best. Only send pictures you're allowed to use. ${WAITS}`, files: [asFile(image)], components: [sendButton(`gm:logo:own:${team}:${id}`)] };
  }
  const list = logos.designs(team);
  if (!list.length) return { content: `There are no designs for **${name}** yet. To use your own, run the command again and attach a picture in the image box.`, components: [] };
  const menu = new StringSelectMenuBuilder().setCustomId(`gm:logo:look:${team}`).setPlaceholder('Pick a logo').addOptions(list.map((d, i) => ({ label: `${i + 1}. ${d.name}`.slice(0, 100), value: d.key })));
  return { content: `Logos for **${name}**. Pick one to see it bigger, or run the command again with your own picture in the image box.`, files: [asFile(await logos.sheet(team), 'logos.png')], components: [row(menu)] };
}

export async function handleGmLogo(interaction, { logos, team, league, actor }) {
  if (!logos) throw new LeagueError('bad_request', 'Logo picks are off on this server.');
  const { name } = await league.getTeam(team);
  return interaction.editReply({ allowedMentions: { parse: [] }, ...(await picker(logos, { team, name, attachment: interaction.options.getAttachment?.('image'), actor })) });
}

/** The menu of designs, and the Send buttons: gm:logo:look|design|own:TEAM[:which]. */
export async function handleLogoButton(interaction, { logos, actor }) {
  if (!logos) throw new LeagueError('bad_request', 'Logo picks are off on this server.');
  const [, , what, team, which] = interaction.customId.split(':');
  actor = { ...actor, staff: isStaff(interaction) };
  await logos.onlyOwner(team, actor);
  if (what === 'look') {
    const d = logos.design(team, interaction.values[0]);
    // The menu stays, so they can look at another one.
    return interaction.update({ content: `**${d.name}**. ${WAITS}`, files: [asFile(d.image)], attachments: [], components: [interaction.message.components[0], sendButton(`gm:logo:design:${team}:${d.key}`)] });
  }
  await logos.ask(what === 'design' ? { team, designKey: which, actor } : { team, id: which, actor });
  return interaction.update({ content: `Sent to league staff. ${WAITS} You can take it back with /gm offers.`, components: [] });
}

export async function handleLogos(interaction, { logos, league, settings }) {
  const only = (content, extra = {}) => interaction.editReply({ content, allowedMentions: { parse: [] }, ...extra });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!isStaff(interaction)) return only(`Only ${config.transactionRoleNames.join(' or ')} can use /logos.`);
  if (!logos) return only('Logo picks are off on this server.');
  const sub = interaction.options.getSubcommand();
  try {
    if (sub === 'open') {
      const ch = interaction.options.getChannel('staff-channel', true);
      if (ch.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) return only(`Everyone can see <#${ch.id}>. Logos wait for approval there, so it has to be a private staff channel.`);
      const lacks = FILE_NEEDS.filter(([, bit]) => !ch.permissionsFor(interaction.guild.members.me)?.has(bit)).map(([n]) => n);
      if (lacks.length) return only(`I can't post in <#${ch.id}> yet. Give me ${lacks.join(', ')} there, then try again.`);
      await settings.setTeamLogos({ open: true, channel: ch.id });
      return only(`Logo picks are open. Owners use /gm logo, and their picks come to <#${ch.id}> for staff to accept or decline.`);
    }
    if (sub === 'close') {
      await settings.setTeamLogos({ open: false });
      return only('Logo picks are closed. Teams keep the logos they have, and picks already sent can still be answered.');
    }
    if (sub === 'choose') {
      const t = await league.getTeam(interaction.options.getString('team', true));
      return only('', await picker(logos, { team: t.code, name: t.name, attachment: interaction.options.getAttachment('image'), actor: { discordUserId: interaction.user.id, staff: true } }));
    }
    if (sub === 'roblox') {
      const t = await league.getTeam(interaction.options.getString('team', true));
      const image = interaction.options.getString('image');
      if (image) {
        await logos.linkRoblox(t.code, image);
        return only(`**${t.name}** now use that image in the Front Office, the draft hall and on the website.`);
      }
      const r = await logos.publish(t.code);
      return only(r.done ? `The **${t.name}** logo is on Roblox.` : r.why);
    }
    const s = await logos.status();
    const waiting = s.teams.filter((t) => t.image);
    const lines = s.teams.map((t) => `**${t.team.name}**: ${t.design ? `${t.design}${t.onRoblox ? '' : ' (not on Roblox yet)'}` : t.robloxOnly ? 'a Roblox image' : 'no logo yet'} · ${t.designs} design${t.designs === 1 ? '' : 's'} to pick from`);
    const text = [s.open ? `Open. Picks go to <#${s.channel}>.` : 'Closed. Open it with /logos open.', s.canUpload ? 'Approved logos are uploaded to Roblox by themselves.' : 'Approved logos have to be uploaded to Roblox by hand, then linked with /logos roblox.', '', ...lines].join('\n');
    return only('', {
      embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  TEAM LOGOS` }).setDescription(text.slice(0, 4000)).setFooter({ text: theme.footer })],
      files: waiting.slice(0, 10).map((t) => asFile(t.image, `${t.team.code}.png`)),
    });
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return only(err.message);
  }
}
