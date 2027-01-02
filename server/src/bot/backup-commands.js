// /backup: staff keep, download and restore copies of the league database.
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { config } from '../config.js';
import { isStaff } from './office-bot.js';

const WHY = { start: 'before an update', daily: 'daily', manual: 'by staff', 'before-restore': 'before a restore', 'before-delete': 'before a season was deleted' };
const line = (b) => `\`${b.name}\` · <t:${Math.floor(b.at / 1000)}:f> · ${WHY[b.reason]} · ${Math.max(1, Math.round(b.bytes / 1024))} KB`;
const refuse = (i) => i.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can use /backup.`, flags: MessageFlags.Ephemeral });

export async function handleBackup(interaction, { backups }) {
  if (!isStaff(interaction)) return refuse(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!backups?.enabled) return interaction.editReply('This server uses a hosted database, so back it up with your host.');
  const sub = interaction.options.getSubcommand();
  try {
    if (sub === 'now') {
      const b = backups.make('manual');
      const zip = zlib.gzipSync(fs.readFileSync(b.path));
      const files = zip.length < 9 * 1024 * 1024 ? [new AttachmentBuilder(zip, { name: `${b.name}.gz` })] : [];
      return interaction.editReply({ content: `Saved ${line(b)}\n${b.rows.games} games, ${b.rows.transactions} transactions, ${b.rows.account_links} linked accounts.${files.length ? '\nDownload the file to keep a copy off the server. It holds linked accounts, so keep it private.' : ''}`, files });
    }
    if (sub === 'list') {
      const all = backups.list();
      return interaction.editReply(all.length ? all.slice(0, 15).map(line).join('\n') : 'No backups yet.');
    }
    const b = backups.find(interaction.options.getString('backup', true));
    const rows = backups.check(b.path);
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`backup:restore:${b.name}`).setLabel('Restore it').setStyle(ButtonStyle.Danger));
    return interaction.editReply({
      content: `Go back to ${line(b)}?\nIt has ${rows.games} games, ${rows.transactions} transactions and ${rows.account_links} linked accounts. Everything since then is undone, and the server restarts, which takes about a minute. The league as it is now is saved first, so you can undo this.`,
      components: [row],
    });
  } catch (err) {
    return interaction.editReply(`That didn't work: ${err.message}`);
  }
}

export async function handleBackupButton(interaction, { backups, restart = () => process.exit(1) }) {
  if (!isStaff(interaction)) return refuse(interaction);
  const name = interaction.customId.split(':').slice(2).join(':');
  try {
    backups.requestRestore(name, interaction.user.id);
  } catch (err) {
    return interaction.reply({ content: `That didn't work: ${err.message}`, flags: MessageFlags.Ephemeral });
  }
  await interaction.update({ content: `Restoring \`${name}\`. The bot is back in about a minute.`, components: [] });
  setTimeout(restart, 500); // the host starts it again, and the restore runs before the database opens
}

export async function backupAutocomplete(interaction, { backups }) {
  const q = String(interaction.options.getFocused() ?? '').toLowerCase();
  if (!isStaff(interaction)) return interaction.respond([]);
  const all = (backups?.list() ?? []).map((b) => ({ name: `${new Date(b.at).toISOString().slice(0, 16).replace('T', ' ')} UTC · ${WHY[b.reason]}`, value: b.name }));
  return interaction.respond(all.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25));
}
