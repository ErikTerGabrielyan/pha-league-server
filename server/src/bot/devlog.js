// /devlog: short "what changed" notes for the league's dev channel. Each update can ship with an entry in server/devlog/.
// Staff always see the entry first, can edit it, and nothing is posted until they press the button.
import fs from 'node:fs';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { config } from '../config.js';
import { theme } from './theme.js';
import { isStaff } from './office-bot.js';
import { lacking } from './post-commands.js';

const ENTRIES = new URL('../../devlog/', import.meta.url);
const MAX = 4000;
const drafts = new Map(); // staff member's Discord ID -> { number, text }, until they post it or the server restarts

/** Prepared entries, by number. */
export function preparedEntries(dir = ENTRIES) {
  if (!fs.existsSync(dir)) return new Map();
  const files = fs.readdirSync(dir).filter((f) => /^\d+\.md$/.test(f));
  return new Map(files.map((f) => [parseInt(f, 10), fs.readFileSync(new URL(f, dir), 'utf8').trim().slice(0, MAX)]).sort(([a], [b]) => a - b));
}

export function devlogEmbed({ number, text }) {
  return new EmbedBuilder()
    .setColor(theme.accent)
    .setAuthor({ name: `${theme.brand}  ·  DEV LOG` })
    .setTitle(`Dev Log #${number}`)
    .setDescription(text)
    .setFooter({ text: theme.footer })
    .setTimestamp();
}

function preview(draft, channelId) {
  return {
    content: channelId ? `Only you can see this. **Post it** sends it to <#${channelId}>.` : 'Only you can see this. No dev log channel is set yet, so run `/devlog channel:#your-channel` before posting.',
    embeds: [devlogEmbed(draft)],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('devlog:post').setLabel('Post it').setStyle(ButtonStyle.Success).setDisabled(!channelId),
        new ButtonBuilder().setCustomId('devlog:edit').setLabel('Edit').setStyle(ButtonStyle.Secondary)
      ),
    ],
    allowedMentions: { parse: [] },
  };
}

function editor({ number, text }) {
  const box = new TextInputBuilder().setCustomId('text').setLabel('What changed').setStyle(TextInputStyle.Paragraph).setMaxLength(MAX).setRequired(true);
  if (text) box.setValue(text);
  return new ModalBuilder().setCustomId('devlog:text').setTitle(`Dev Log #${number}`).addComponents(new ActionRowBuilder().addComponents(box));
}

const refuse = (i) => i.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can use /devlog.`, flags: MessageFlags.Ephemeral });
const lastPosted = async (settings) => (await settings.get('devlog_last')) ?? 1; // #1 was posted by hand

export async function handleDevlog(interaction, { settings, entries = preparedEntries() }) {
  if (!isStaff(interaction)) return refuse(interaction);
  const channel = interaction.options.getChannel('channel');
  if (channel) {
    const lacks = lacking(channel, interaction.guild.members.me, false);
    if (lacks.length) return interaction.reply({ content: `I can't post in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then try again.`, flags: MessageFlags.Ephemeral });
    await settings.setChannel('devlog', channel.id);
  }
  const last = await lastPosted(settings);
  const number = interaction.options.getInteger('number') ?? [...entries.keys()].find((n) => n > last) ?? last + 1;
  const draft = { number, text: entries.get(number) ?? '' };
  drafts.set(interaction.user.id, draft);
  if (!draft.text) return interaction.showModal(editor(draft));
  return interaction.reply({ ...preview(draft, await settings.channel('devlog')), flags: MessageFlags.Ephemeral });
}

/** The edit box was sent: show the new text, still only to them. */
export async function handleDevlogText(interaction, { settings }) {
  if (!isStaff(interaction)) return refuse(interaction);
  const draft = drafts.get(interaction.user.id);
  const text = interaction.fields.getTextInputValue('text').trim();
  if (!draft || !text) return interaction.reply({ content: `Run /devlog again to start over.${text ? `\nYour text:\n${text.slice(0, 1800)}` : ''}`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  draft.text = text;
  const next = preview(draft, await settings.channel('devlog'));
  return interaction.isFromMessage?.() ? interaction.update(next) : interaction.reply({ ...next, flags: MessageFlags.Ephemeral });
}

export async function handleDevlogButton(interaction, { settings }) {
  if (!isStaff(interaction)) return refuse(interaction);
  const draft = drafts.get(interaction.user.id);
  if (!draft) return interaction.update({ content: 'Run /devlog again to start over.', embeds: [], components: [] });
  if (interaction.customId === 'devlog:edit') return interaction.showModal(editor(draft));
  const channelId = await settings.channel('devlog');
  if (!channelId) return interaction.update(preview(draft, ''));
  drafts.delete(interaction.user.id); // a second press must not post it twice
  try {
    const channel = await interaction.client.channels.fetch(channelId);
    const message = await channel.send({ embeds: [devlogEmbed(draft)], allowedMentions: { parse: [] } });
    await settings.set('devlog_last', Math.max(draft.number, await lastPosted(settings)));
    return interaction.update({ content: `Posted Dev Log #${draft.number}: ${message.url}`, embeds: [], components: [] });
  } catch (err) {
    drafts.set(interaction.user.id, draft);
    throw new Error(`I couldn't post in <#${channelId}> (${err.message}).`);
  }
}
