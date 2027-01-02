import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, Collection } from 'discord.js';
import { linkChannels, linkElsewhere } from '../src/bot/link-channel.js';

const ch = (id, name, { type = ChannelType.GuildText, can = true } = {}) => ({ id, name, type, permissionsFor: () => ({ has: () => can }) });
const at = (channels, channelId, channel = null) => ({ guild: { channels: { cache: new Collection(channels.map((c) => [c.id, c])) } }, member: {}, channelId, channel });
const fbl = { linkChannelId: '', linkChannelName: 'bot-commands' };
const bot = ch('1', 'bot-commands'), chat = ch('2', 'general');

test('/link works in #bot-commands and its threads, and sends people there from anywhere else', () => {
  assert.equal(linkElsewhere(at([bot, chat], '1'), fbl), null);
  assert.equal(linkElsewhere(at([bot, chat], '9', { isThread: () => true, parentId: '1' }), fbl), null);
  assert.equal(linkElsewhere(at([bot, chat], '2'), fbl).id, '1');
});

test('/link works anywhere when the channel is missing, turned off, or this person cannot use it', () => {
  assert.equal(linkElsewhere(at([chat], '2'), fbl), null);
  assert.equal(linkElsewhere(at([bot, chat], '2'), { ...fbl, linkChannelName: '' }), null);
  assert.equal(linkElsewhere(at([ch('1', 'bot-commands', { can: false }), chat], '2'), fbl), null);
  assert.equal(linkElsewhere({ guild: null, channelId: '2' }, fbl), null);
});

test('the channel is found with an emoji in its name, but not a staff, voice or category one', () => {
  const list = [ch('1', '🤖│bot-commands'), ch('3', 'staff-bot-commands'), ch('4', 'bot-commands', { type: ChannelType.GuildVoice }), ch('5', 'Bot-Commands', { type: ChannelType.GuildCategory })];
  assert.deepEqual(linkChannels(at(list, '2').guild, fbl).map((c) => c.id), ['1']);
});

test('LINK_CHANNEL_ID wins over the name', () => {
  assert.equal(linkElsewhere(at([bot, chat], '1'), { ...fbl, linkChannelId: '2' }).id, '2');
});
