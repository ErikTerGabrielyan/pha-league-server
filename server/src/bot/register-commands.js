// Registers the slash commands with Discord. Guild commands update instantly, so we register to DISCORD_GUILD_ID.
import { REST, Routes } from 'discord.js';
import { config } from '../config.js';
import { commandDefinitions } from './commands.js';

if (!config.discordToken || !config.discordClientId || !config.discordGuildId) {
  console.error('Set DISCORD_TOKEN, DISCORD_CLIENT_ID and DISCORD_GUILD_ID in .env first.');
  process.exit(1);
}

const rest = new REST().setToken(config.discordToken);
const data = await rest.put(Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId), {
  body: commandDefinitions,
});
console.log(`Registered ${data.length} commands in server ${config.discordGuildId}: ${data.map((c) => '/' + c.name).join(', ')}`);
