// /writers and the buttons staff use on a writer's draft (src/writers.js). Each writer posts through its own webhook,
// which is how one bot can use three names and pictures. That needs Manage Webhooks in the channel.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { config } from '../config.js';
import { WRITERS, face } from '../writers.js';
import { isStaff } from './office-bot.js';
import { lacking } from './post-commands.js';
import { theme } from './theme.js';

const quiet = { parse: [] };
const only = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: quiet });
const COLOR = { topper: 0xf0b429, penn: 0xc8102e, mike: 0xff3d9a };

const buttons = (id) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`writer:post:${id}`).setLabel('Post').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`writer:rewrite:${id}`).setLabel('Rewrite').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`writer:skip:${id}`).setLabel('Skip').setStyle(ButtonStyle.Secondary)
  );

/** The draft as staff see it. Without an id there are no buttons (a preview). */
async function staffView(writers, d) {
  const look = await writers.dress(d.writer, d.facts, d.copy);
  const embed = new EmbedBuilder()
    .setColor(COLOR[d.writer])
    .setAuthor({ name: `${WRITERS[d.writer].name}  ·  ${d.id ? 'DRAFT' : 'PREVIEW'}` })
    .setDescription([look.text, look.poll ? `**Poll: ${look.poll.question.text}**\n${look.poll.answers.map((a) => `• ${a.text}`).join('\n')}` : ''].filter(Boolean).join('\n\n').slice(0, 4000))
    .setFooter({ text: `Written by ${d.by === 'claude' ? 'Claude' : 'the built-in writer'}${d.id ? ' · Check it before you post it' : ''}` });
  if (look.card) embed.setImage('attachment://card.png');
  return { look, message: { content: '', embeds: [embed], files: look.card ? [{ attachment: look.card.file, name: 'card.png' }] : [], components: d.id ? [buttons(d.id)] : [], allowedMentions: quiet } };
}

/** How src/writers.js reaches Discord. */
export function writerPosts(client, writers) {
  async function hook(channel, writer) {
    const mine = (await channel.fetchWebhooks()).find((h) => h.owner?.id === client.user.id && h.name === WRITERS[writer].name && h.token);
    return mine ?? channel.createWebhook({ name: WRITERS[writer].name, avatar: face(writer), reason: 'A beat writer' });
  }
  return {
    async show(d) {
      const { staff } = await writers.status();
      const channel = await client.channels.fetch(staff);
      const { look, message } = await staffView(writers, d);
      try {
        const sent = await channel.send(message);
        return { staff_channel_id: channel.id, staff_message_id: sent.id };
      } finally {
        look.clean();
      }
    },
    async publish(d, channelId) {
      const channel = await client.channels.fetch(channelId);
      const h = await hook(channel, d.writer);
      const look = await writers.dress(d.writer, d.facts, d.copy);
      try {
        const sent = await h.send({ content: look.text, files: look.card ? [{ attachment: look.card.file, name: `${d.writer}.png` }] : [], allowedMentions: quiet });
        if (look.poll) {
          // On its own, because a poll can't share a message with a picture. Half a post is worse than none.
          try {
            await h.send({ poll: look.poll, allowedMentions: quiet });
          } catch (err) {
            await h.deleteMessage(sent.id).catch(() => {});
            throw err;
          }
        }
        return sent.id;
      } finally {
        look.clean();
      }
    },
    async close(d, note) {
      const channel = await client.channels.fetch(d.staff_channel_id);
      const m = await channel.messages.fetch(d.staff_message_id);
      await m.edit({ content: note, components: [], allowedMentions: quiet });
    },
  };
}

export async function handleWriterButton(interaction, { writers }) {
  if (!isStaff(interaction)) return only(interaction, `Only ${config.transactionRoleNames.join(' or ')} can use these.`);
  const [, what, raw] = interaction.customId.split(':');
  const id = Number(raw);
  await interaction.deferUpdate();
  const tell = (content) => interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: quiet });
  const who = `<@${interaction.user.id}>`;
  if (what === 'post') {
    const r = await writers.approve(id, interaction.user.id);
    return r.ok ? interaction.editReply({ content: `Posted in <#${r.channel}> by ${who}.`, components: [], allowedMentions: quiet }) : tell(r.why);
  }
  if (what === 'skip') {
    const r = await writers.skip(id, interaction.user.id);
    return r.ok ? interaction.editReply({ content: `Skipped by ${who}.`, components: [], allowedMentions: quiet }) : tell(r.why);
  }
  const r = await writers.rewrite(id, interaction.user.id);
  if (!r.ok) return tell(r.why);
  const { look, message } = await staffView(writers, r.draft);
  try {
    return await interaction.editReply({ ...message, attachments: [] });
  } finally {
    look.clean();
  }
}

export async function handleWriters(interaction, { writers, settings }) {
  if (!isStaff(interaction)) return only(interaction, `Only ${config.transactionRoleNames.join(' or ')} can use /writers.`);
  if (!writers) return only(interaction, 'Graphics are off on this server.');
  const sub = interaction.options.getSubcommand();
  const who = interaction.options.getString('who');

  if (sub === 'setup') {
    const channel = interaction.options.getChannel('channel', true), staff = interaction.options.getChannel('staff-channel', true);
    const me = interaction.guild.members.me;
    if (channel.id === staff.id) return only(interaction, 'Pick two different channels: one for the league and a private one for drafts.');
    if (staff.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) return only(interaction, `Everyone can see <#${staff.id}>. Drafts need a private staff channel.`);
    const lacks = lacking(channel, me, true);
    if (!channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageWebhooks)) lacks.push('Manage Webhooks');
    if (lacks.length) return only(interaction, `I can't post as the writers in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then try again.`);
    const staffLacks = lacking(staff, me, true);
    if (staffLacks.length) return only(interaction, `I can't send drafts to <#${staff.id}> yet. Give me ${staffLacks.join(', ')} there, then try again.`);
    await settings.setWriters({ channel: channel.id, staff: staff.id });
    return only(interaction, `Drafts go to <#${staff.id}>. When staff press Post, they go to <#${channel.id}>. Turn a writer on with /writers on.`);
  }
  if (sub === 'on') {
    const w = await settings.writers();
    if (!w.channel || !w.staff) return only(interaction, 'Pick the channels first with /writers setup.');
    await writers.turn(who, true);
    const { season } = await writers.status();
    return only(interaction, `${WRITERS[who].name} is on and covers ${WRITERS[who].beat}. Every draft waits for staff in <#${w.staff}>.${season.test ? ` Nothing comes yet, because **${season.name}** is a test season.` : ''}`);
  }
  if (sub === 'off') {
    await writers.turn(who, false);
    return only(interaction, `${WRITERS[who].name} is off. Drafts already in the staff channel can still be posted or skipped.`);
  }
  if (sub === 'leave-out') {
    const player = interaction.options.getString('player', true).trim(), undo = interaction.options.getBoolean('undo') ?? false;
    const { leaveOut } = await settings.writers();
    const rest = leaveOut.filter((n) => n.toLowerCase() !== player.toLowerCase());
    await settings.setWriters({ leaveOut: undo ? rest : [...rest, player] });
    return only(interaction, undo ? `Hot Mike can mention ${player} again.` : `Hot Mike won't mention ${player}. Drafts already waiting may still do, so check those.`);
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (sub === 'preview') {
    const d = await writers.preview(who);
    if (!d) return interaction.editReply("There's nothing saved to write about yet.");
    const { look, message } = await staffView(writers, d);
    try {
      return await interaction.editReply(message);
    } finally {
      look.clean();
    }
  }
  const s = await writers.status();
  const lines = [
    ...Object.entries(WRITERS).map(([k, w]) => `**${w.name}**: ${s.on[k] ? 'on' : 'off'} · ${w.beat}`),
    '',
    `**Posts in**: ${s.channel ? `<#${s.channel}>` : 'not set'} · **Drafts in**: ${s.staff ? `<#${s.staff}>` : 'not set'}`,
    `**Words by**: ${s.claude ? 'Claude, with the built-in writer as backup' : 'the built-in writer'}`,
    ...(s.season.test ? [`**${s.season.name}** is a test season, so they stay quiet.`] : []),
    ...(s.leaveOut.length ? [`**Left out of Hot Mike's posts**: ${s.leaveOut.join(', ')}`] : []),
  ];
  if (s.last.length) lines.push('', '**Latest**', ...s.last.map((d) => `${WRITERS[d.writer]?.name ?? d.writer}: ${d.status}${d.note ? `, ${d.note}` : ''} · <t:${Math.floor(Number(d.updated_at) / 1000)}:R>`));
  return interaction.editReply({ embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  WRITERS` }).setDescription(lines.join('\n').slice(0, 4000)).setFooter({ text: theme.footer })], allowedMentions: quiet });
}
