// Slash command definitions. Run `npm run register-commands` after changing these.
import { PLAY_COMMANDS } from './play-commands.js';
import { ANALYTICS_COMMANDS } from './analytics-commands.js';
import { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, ChannelType } from 'discord.js';
import { config } from '../config.js';
import { LOOKS, MOVES } from './move-bars.js';
import { JERSEYS, SPECIAL_MADE } from '../kits.js';
import { NOTE_MAX, SHOWS } from '../portal.js';
import { BACKUPS, POSITIONS } from '../signups.js';

// Commands that change the whole league. Normally for people with Manage Server or Administrator. With STAFF_RUN_LEAGUE
// on they show to anyone with Manage Roles, and the bot then checks for a league staff role before running them.
export const STAFF_LEAGUE_COMMANDS = ['import-results', 'new-season', 'delete-season', 'team-owner', 'owner-reveal', 'team', ...(config.leagueShort === 'FBL' ? ['welcome'] : [])];
const leagueWide = (perm) => (config.staffRunLeague ? PermissionFlagsBits.ManageRoles : perm);

const pictureOption = (o) => o.setName('what').setDescription('Which posts').setRequired(true).addChoices({ name: 'Score graphics and recaps', value: 'recaps' }, { name: 'Draft pick cards', value: 'picks' });
const whatOption = (o) => pictureOption(o).addChoices({ name: 'Restored games (staff log)', value: 'restores' });
const moveOption = (o) => o.setName('move').setDescription('Only for one kind of move').addChoices(...Object.entries(MOVES).map(([value, name]) => ({ name, value })));
const whichMove = (o) => moveOption(o).setDescription('Which kind of move').setRequired(true);
const spotOption = (name, text, list, required = false) => (o) => o.setName(name).setDescription(text).setRequired(required).addChoices(...list.map((p) => ({ name: p, value: p })));
const noteOption = (o) => o.setName('message').setDescription('A short message, no links').setMaxLength(NOTE_MAX);
const specials = SPECIAL_MADE.map((j) => JERSEYS[j].toLowerCase()).join(' or ');
const jerseyOption = (o) => o.setName('jersey').setDescription('What to wear').setRequired(true).addChoices(...SPECIAL_MADE.map((j) => ({ name: JERSEYS[j], value: j })), { name: 'Normal home or away', value: 'normal' });
const myTeamOption = (o) => o.setName('my_team').setDescription('Only if you run more than one team').setAutocomplete(true);

const oldNameOption = (o) => o.setName('old-name').setDescription('Which old account, if they named more than one').setMaxLength(20);

const guideOption = (o) => o.setName('which').setDescription('Which post').setRequired(true).addChoices({ name: 'Welcome guide (#things-to-know)', value: 'guide' }, { name: 'How to link (#bot-commands)', value: 'linking' });
const guidesCommand = new SlashCommandBuilder()
  .setName('welcome')
  .setDescription("Staff: the League Office's welcome guide and how-to-link post")
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(leagueWide(PermissionFlagsBits.ManageGuild))
  .addSubcommand((s) => s.setName('preview').setDescription('See it, only you, without posting').addStringOption(guideOption))
  .addSubcommand((s) => s.setName('post').setDescription('Post and pin it, or update the one already there').addStringOption(guideOption)
    .addChannelOption((o) => o.setName('channel').setDescription('Default: the channel named in the choice').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)));

const writerOption = (o) => o.setName('who').setDescription('Which writer').setRequired(true).addChoices({ name: 'Topper Shelf (power rankings)', value: 'topper' }, { name: 'Penn Signwell (signings and trades)', value: 'penn' }, { name: 'Hot Mike (polls and jokes)', value: 'mike' });

export const commandDefinitions = [
  new SlashCommandBuilder()
    .setName('link')
    .setDescription(`Link your Roblox account using the code shown in the ${config.leagueShort} game`)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o.setName('code').setDescription('Your 6-character code from the game, e.g. K7QX2M. Never share it with anyone').setRequired(true).setMinLength(4).setMaxLength(16)
    ),

  new SlashCommandBuilder()
    .setName('whois')
    .setDescription('Show the Roblox account(s) linked to a member')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('member').setDescription('Leave empty to see your own')),

  new SlashCommandBuilder()
    .setName('unlink')
    .setDescription('Staff: remove a Roblox link')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addStringOption((o) => o.setName('roblox_id').setDescription('Roblox user ID to unlink'))
    .addUserOption((o) => o.setName('member').setDescription('Unlink every Roblox account of this member')),

  new SlashCommandBuilder()
    .setName('sign')
    .setDescription('League office: sign a free agent or hire a coach')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true))
    .addUserOption((o) => o.setName('member').setDescription('Discord member (uses their linked Roblox account)'))
    .addStringOption((o) => o.setName('roblox').setDescription('Or a Roblox username'))
    .addNumberOption((o) => o.setName('stars').setDescription('Star rating, 0 to 5').setMinValue(0).setMaxValue(5))
    .addStringOption((o) =>
      o
        .setName('role')
        .setDescription('Player (default), head coach or assistant coach')
        .addChoices({ name: 'Player', value: 'P' }, { name: 'Head coach', value: 'HC' }, { name: 'Assistant coach', value: 'AHC' })
    )
    .addStringOption((o) => o.setName('release').setDescription('Who the team releases if this would put it over the star cap').setAutocomplete(true))
    .addBooleanOption((o) => o.setName('override_cap').setDescription('Allow going over the star cap'))
    .addBooleanOption((o) => o.setName('skip_waivers').setDescription('Sign somebody who joined after the draft and is on waivers')),

  new SlashCommandBuilder()
    .setName('release')
    .setDescription('League office: release a player to free agency')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('player').setDescription('Player on a roster').setRequired(true).setAutocomplete(true)),

  new SlashCommandBuilder()
    .setName('trade')
    .setDescription('League office: swap two players, or move one player to a team')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('player').setDescription('Player on a roster').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('for_player').setDescription('Player they are swapped for').setAutocomplete(true))
    .addStringOption((o) => o.setName('to_team').setDescription('Or the team they move to').setAutocomplete(true))
    .addBooleanOption((o) => o.setName('override_cap').setDescription('Allow going over the star cap')),

  new SlashCommandBuilder()
    .setName('roster')
    .setDescription("Show a team's roster and star cap")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true)),

  new SlashCommandBuilder()
    .setName('import-results')
    .setDescription('Staff: read past result posts from a channel into the league stats')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(leagueWide(PermissionFlagsBits.ManageGuild))
    .addChannelOption((o) => o.setName('channel').setDescription('Channel with FBL League Results posts').setRequired(true))
    .addIntegerOption((o) => o.setName('limit').setDescription('How many recent messages to read (default 500)').setMinValue(1).setMaxValue(5000)),
  new SlashCommandBuilder()
    .setName('new-season')
    .setDescription('Admin: start a season (like the test season) and show it on the website')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(leagueWide(PermissionFlagsBits.Administrator))
    .addStringOption((o) => o.setName('name').setDescription('Season name, e.g. Test Season').setRequired(true).setMaxLength(40))
    .addIntegerOption((o) => o.setName('number').setDescription('Leave empty for the next free number. A number already in the history is refused').setMinValue(0).setMaxValue(999))
    .addBooleanOption((o) => o.setName('test').setDescription('Test season: kept out of career and all-time totals on the website'))
    .addStringOption((o) => o.setName('short').setDescription('Short label, e.g. TS0').setMaxLength(16))
    .addNumberOption((o) => o.setName('cap').setDescription('Team star cap (default: same as now)').setMinValue(1).setMaxValue(100))
    .addBooleanOption((o) => o.setName('copy_rosters').setDescription('Start with the current rosters (default: no, empty rosters)'))
    .addBooleanOption((o) => o.setName('clear_owners').setDescription('Start with no team owners (default: no, teams keep their owners)')),
  new SlashCommandBuilder()
    .setName('delete-season')
    .setDescription('Admin: delete a finished test season for good (shows what goes, and asks first)')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(leagueWide(PermissionFlagsBits.Administrator))
    .addIntegerOption((o) => o.setName('season').setDescription('Which test season').setRequired(true).setAutocomplete(true)),
  new SlashCommandBuilder()
    .setName('export-history')
    .setDescription('Staff: save a channel\'s message history to a file (for building readers)')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((o) => o.setName('channel').setDescription('Channel to save').setRequired(true))
    .addIntegerOption((o) => o.setName('limit').setDescription('How many recent messages (default 5000)').setMinValue(1).setMaxValue(50000)),
  new SlashCommandBuilder()
    .setName('schedule')
    .setDescription('League schedule')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('list').setDescription('Upcoming games').addStringOption((o) => o.setName('team').setDescription('Only this team').setAutocomplete(true)))
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Staff: schedule a game')
        .addStringOption((o) => o.setName('home').setDescription('Home team').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('away').setDescription('Away team').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('when').setDescription('YYYY-MM-DD HH:MM in Eastern time, e.g. 2026-12-20 19:30').setRequired(true))
        .addStringOption((o) => o.setName('venue').setDescription('Arena or server name').setMaxLength(40))
    )
    .addSubcommand((s) =>
      s
        .setName('move')
        .setDescription('Staff: move a game')
        .addStringOption((o) => o.setName('game').setDescription('The game (pick one, or paste its ID)').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('when').setDescription('YYYY-MM-DD HH:MM in Eastern time').setRequired(true))
    )
    .addSubcommand((s) => s.setName('cancel').setDescription('Staff: cancel a game').addStringOption((o) => o.setName('game').setDescription('The game (pick one, or paste its ID)').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) =>
      s
        .setName('build')
        .setDescription('Staff: make a draft of a whole season. Nothing is added until you say so')
        .addStringOption((o) => o.setName('start').setDescription('First day, YYYY-MM-DD').setRequired(true))
        .addStringOption((o) => o.setName('nights').setDescription('Game nights and start times in Eastern time, e.g. Fri 7:30pm, Sat 8pm 9pm').setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName('teams').setDescription('Team codes; a slash splits groups, e.g. PHI TOR / NOR KYO (default: every team)').setMaxLength(1000))
        .addIntegerOption((o) => o.setName('times_each').setDescription('Games against each team, or each team in the same group (default: 1)').setMinValue(1).setMaxValue(20))
        .addIntegerOption((o) => o.setName('games_per_team').setDescription('Instead of times_each: how many games every team gets').setMinValue(1).setMaxValue(100))
        .addIntegerOption((o) => o.setName('times_other').setDescription('With groups: games against each team in the other groups (default: 0)').setMinValue(0).setMaxValue(20))
        .addIntegerOption((o) => o.setName('series').setDescription('Games in a row against the same team on one night (default: 1)').setMinValue(1).setMaxValue(7))
        .addIntegerOption((o) => o.setName('per_week').setDescription('Most games a team plays in a week (default: 1)').setMinValue(1).setMaxValue(50))
        .addIntegerOption((o) => o.setName('per_night').setDescription('Most games a team plays in a night (default: 1)').setMinValue(1).setMaxValue(10))
        .addIntegerOption((o) => o.setName('at_once').setDescription('Most games at the same time (default: no limit)').setMinValue(1).setMaxValue(50))
        .addStringOption((o) => o.setName('skip').setDescription('Dates with no games, e.g. 2027-02-14, 2027-03-07').setMaxLength(500))
        .addStringOption((o) => o.setName('primetime').setDescription('Which of those times are primetime, e.g. Sat 9pm (default: nearest 8pm each night)').setMaxLength(100))
        .addIntegerOption((o) => o.setName('primetime_per_week').setDescription('Primetime games a week (default: 1). Every team gets at least one a season').setMinValue(1).setMaxValue(20))
    )
    .addSubcommand((s) =>
      s
        .setName('edit')
        .setDescription('Staff: switch home and away, or make a game primetime')
        .addStringOption((o) => o.setName('game').setDescription('The game (pick one, or paste its ID)').setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName('swap_sides').setDescription('The home team becomes the away team'))
        .addBooleanOption((o) => o.setName('primetime').setDescription(`In primetime, teams can wear an ${specials}`))
    )
    .addSubcommand((s) => s.setName('balance').setDescription("Staff: each team's home, away and primetime games, and what isn't even"))
    .addSubcommand((s) =>
      s
        .setName('jersey')
        .setDescription('Staff: pick what a team wears in a primetime game')
        .addStringOption((o) => o.setName('game').setDescription('The game').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('team').setDescription('The team').setRequired(true).setAutocomplete(true))
        .addStringOption(jerseyOption)
    )
    .addSubcommand((s) => s.setName('postpone').setDescription('Staff: postpone a game until the teams agree on a new time').addStringOption((o) => o.setName('game').setDescription('The game').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('join-opens').setDescription("Staff: how long before a game its arena opens").addIntegerOption((o) => o.setName('minutes').setDescription('Minutes before game time (default: 60)').setRequired(true).setMinValue(5).setMaxValue(1440)))
    .addSubcommand((s) => s.setName('weeks').setDescription("Staff: weeks that aren't released yet, and a button to release the next one"))
    .addSubcommand((s) =>
      s
        .setName('auto-release')
        .setDescription("Staff: release each week's games by themselves")
        .addStringOption((o) => o.setName('when').setDescription('Day and time in Eastern time, e.g. Mon 6pm, or off').setRequired(true).setMaxLength(30))
        .addBooleanOption((o) => o.setName('post').setDescription('Post the week in the schedule channel (default: yes)'))
    )
    .addSubcommand((s) => s.setName('draft').setDescription('Staff: open the latest season draft again'))
    .addSubcommand((s) => s.setName('clear').setDescription('Staff: take back the unplayed games the season maker added (asks first)')),

  new SlashCommandBuilder()
    .setName('game-times')
    .setDescription("Staff: post changed times, each day's games and tip-off graphics in a channel")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) =>
      s
        .setName('on')
        .setDescription('Pick the channel, and whether tip-off posts ping')
        .addChannelOption((o) => o.setName('channel').setDescription('Where').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addIntegerOption((o) => o.setName('minutes').setDescription('Minutes before a game for the first graphic, 0 for none (default: 15)').setMinValue(0).setMaxValue(60))
        .addBooleanOption((o) => o.setName('ping').setDescription('Ping the two teams in the first graphic (default: yes)'))
        .addBooleanOption((o) => o.setName('at_tipoff').setDescription('Post a second graphic when the game starts (default: yes)'))
    )
    .addSubcommand((s) => s.setName('off').setDescription('Stop posting game times there'))
    .addSubcommand((s) => s.setName('preview').setDescription('See the next game post without sending it').addBooleanOption((o) => o.setName('at_tipoff').setDescription('Show the one for when the game starts'))),

  new SlashCommandBuilder()
    .setName('reminders')
    .setDescription('Staff: ping both teams before their games, with check-in buttons')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) =>
      s
        .setName('on')
        .setDescription('Start sending reminders in a channel')
        .addChannelOption((o) => o.setName('channel').setDescription('Where').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addIntegerOption((o) => o.setName('hours_before').setDescription('Hours before the game for the first reminder (default: 6)').setMinValue(1).setMaxValue(72))
        .addIntegerOption((o) => o.setName('last_call').setDescription('Minutes before the game to ping anyone who has not answered, 0 for never (default: 30)').setMinValue(0).setMaxValue(180))
        .addIntegerOption((o) => o.setName('players').setDescription('Players a team needs, goalkeeper included (default: 4)').setMinValue(1).setMaxValue(10))
    )
    .addSubcommand((s) => s.setName('off').setDescription('Stop sending reminders'))
    .addSubcommand((s) => s.setName('status').setDescription('Is it on, where, and what was sent lately'))
    .addSubcommand((s) => s.setName('preview').setDescription('See the next reminder without sending it'))
    .addSubcommand((s) => s.setName('checkins').setDescription("Who's coming to a game, and who didn't show").addStringOption((o) => o.setName('game').setDescription('The game').setRequired(true).setAutocomplete(true))),

  new SlashCommandBuilder()
    .setName('gm')
    .setDescription('Team owners and coaches: offers, trades, games and your team')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('offers').setDescription('Answer or withdraw offers that are waiting'))
    .addSubcommand((s) =>
      s
        .setName('sign')
        .setDescription('Offer a free agent a place on your team')
        .addStringOption((o) => o.setName('player').setDescription('Pick from the free agents').setAutocomplete(true))
        .addUserOption((o) => o.setName('member').setDescription('Or pick them from this Discord'))
        .addStringOption((o) => o.setName('role').setDescription('Default: player').addChoices({ name: 'Player', value: 'P' }, { name: 'Head coach', value: 'HC' }, { name: 'Assistant coach', value: 'AHC' }))
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) =>
      s
        .setName('claim')
        .setDescription('Claim a player who is on waivers. Only your team sees it')
        .addStringOption((o) => o.setName('player').setDescription('Who you want').setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) => o.setName('choice').setDescription('1 = the player you want most (default: after your other claims)').setMinValue(1).setMaxValue(25))
        .addStringOption((o) => o.setName('release').setDescription('Who to release if you need the cap room').setAutocomplete(true))
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) => s.setName('claims').setDescription('See your waiver claims, or take one back').addStringOption(myTeamOption))
    .addSubcommand((s) =>
      s
        .setName('trade')
        .setDescription('Offer another team a trade. Pick only the team, and menus open for the players')
        .addStringOption((o) => o.setName('team').setDescription('The other team').setAutocomplete(true))
        .addStringOption((o) => o.setName('give').setDescription('Your player').setAutocomplete(true))
        .addStringOption((o) => o.setName('get').setDescription('Their player').setAutocomplete(true))
        .addStringOption((o) => o.setName('give2').setDescription('Another of your players').setAutocomplete(true))
        .addStringOption((o) => o.setName('get2').setDescription('Another of their players').setAutocomplete(true))
        .addStringOption((o) => o.setName('give3').setDescription('Another of your players').setAutocomplete(true))
        .addStringOption((o) => o.setName('get3').setDescription('Another of their players').setAutocomplete(true))
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) =>
      s
        .setName('game')
        .setDescription('Send another team a schedule request')
        .addStringOption((o) => o.setName('opponent').setDescription('The other team').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('when').setDescription('YYYY-MM-DD HH:MM in Eastern time, e.g. 2027-01-20 19:30').setRequired(true))
        .addStringOption((o) => o.setName('venue').setDescription('Arena or server name').setMaxLength(40))
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) =>
      s
        .setName('move')
        .setDescription('Offer the other team a new time for one of your games, or ask to postpone it')
        .addStringOption((o) => o.setName('game').setDescription('The game').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('when').setDescription('YYYY-MM-DD HH:MM in Eastern time. Leave empty to postpone without a new time'))
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) =>
      s
        .setName('jersey')
        .setDescription(`Wear your ${specials} in a primetime game`)
        .addStringOption((o) => o.setName('game').setDescription('Your primetime game').setRequired(true).setAutocomplete(true))
        .addStringOption(jerseyOption)
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) =>
      s
        .setName('release')
        .setDescription('Release one of your players')
        .addStringOption((o) => o.setName('player').setDescription('Your player').setRequired(true).setAutocomplete(true))
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) =>
      s
        .setName('team')
        .setDescription('Ask league staff to change your team name, colors or logo')
        .addStringOption((o) => o.setName('name').setDescription('New full name').setMaxLength(40))
        .addStringOption((o) => o.setName('color').setDescription('Main color, like #C8102E').setMaxLength(7))
        .addStringOption((o) => o.setName('color2').setDescription('Second color, like #FFFFFF').setMaxLength(7))
        .addStringOption((o) => o.setName('logo').setDescription('Roblox image ID or link').setMaxLength(200))
        .addStringOption(myTeamOption)
    )
    .addSubcommand((s) =>
      s
        .setName('logo')
        .setDescription("Owners: pick your team's logo, or send your own")
        .addAttachmentOption((o) => o.setName('image').setDescription('Your own picture. Leave empty to see the designs made for your team'))
        .addStringOption(myTeamOption)
    ),

  new SlashCommandBuilder()
    .setName('logos')
    .setDescription('Staff: let owners pick team logos')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription("See if picks are open, and every team's logo"))
    .addSubcommand((s) =>
      s
        .setName('open')
        .setDescription('Let owners pick a logo with /gm logo')
        .addChannelOption((o) => o.setName('staff-channel').setDescription('Private channel where staff accept or decline each pick').setRequired(true).addChannelTypes(ChannelType.GuildText))
    )
    .addSubcommand((s) => s.setName('close').setDescription('Stop new picks. Teams keep their logos'))
    .addSubcommand((s) =>
      s
        .setName('choose')
        .setDescription('Pick a logo for a team yourself, also while picks are closed')
        .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true))
        .addAttachmentOption((o) => o.setName('image').setDescription('A picture, instead of one of the designs'))
    )
    .addSubcommand((s) =>
      s
        .setName('roblox')
        .setDescription("Finish an approved logo: put it on Roblox, or link it once it's there")
        .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('image').setDescription('Roblox image ID or link, if you uploaded it by hand').setMaxLength(200))
    ),

  new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Staff: save, list or restore copies of the league database')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('now').setDescription('Save a copy and get the file'))
    .addSubcommand((s) => s.setName('list').setDescription('Saved copies, newest first'))
    .addSubcommand((s) => s.setName('restore').setDescription('Go back to a saved copy (asks first)').addStringOption((o) => o.setName('backup').setDescription('Which copy').setRequired(true).setAutocomplete(true))),

  new SlashCommandBuilder()
    .setName('team-owner')
    .setDescription('Admin: set who owns a team (they can make offers and moves in the Front Office)')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(leagueWide(PermissionFlagsBits.Administrator))
    .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true))
    .addUserOption((o) => o.setName('member').setDescription('Discord member (uses their linked Roblox account)'))
    .addStringOption((o) => o.setName('roblox_id').setDescription('Or a Roblox user ID (leave both empty to clear)')),

  new SlashCommandBuilder()
    .setName('owner-reveal')
    .setDescription('Admin: line up new team owners in secret and reveal them one at a time')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(leagueWide(PermissionFlagsBits.Administrator))
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Line up an owner and see the graphic, only you. Nothing changes until you reveal it')
        .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true))
        .addUserOption((o) => o.setName('member').setDescription('Discord member (uses their linked Roblox account)'))
        .addStringOption((o) => o.setName('roblox_id').setDescription("Or a Roblox user ID (leave both empty for the team's owner now)"))
    )
    .addSubcommand((s) => s.setName('preview').setDescription('Look at one again, only you, with the button that posts it').addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('list').setDescription('See who is lined up and who is revealed'))
    .addSubcommand((s) => s.setName('remove').setDescription('Take one off the list').addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('channel').setDescription('Where reveals post (default: #franchise-owners)').addChannelOption((o) => o.setName('channel').setDescription('Channel').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))),

  new SlashCommandBuilder()
    .setName('team')
    .setDescription('Admin: add, edit or remove a team')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(leagueWide(PermissionFlagsBits.Administrator))
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Add a team (also makes its Discord role)')
        .addStringOption((o) => o.setName('code').setDescription('2-5 letter code, e.g. NYH').setRequired(true).setMinLength(2).setMaxLength(5))
        .addStringOption((o) => o.setName('name').setDescription('Full name, e.g. New York Hammers (leave empty to bring back an old team by its code)').setMaxLength(64))
        .addStringOption((o) => o.setName('color').setDescription('Main color, hex like #6A2BE0'))
        .addStringOption((o) => o.setName('color2').setDescription('Second color, hex'))
    )
    .addSubcommand((s) =>
      s
        .setName('edit')
        .setDescription('Rename a team or change its colors (renames its Discord role too)')
        .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('name').setDescription('New full name').setMaxLength(64))
        .addStringOption((o) => o.setName('color').setDescription('New main color, hex'))
        .addStringOption((o) => o.setName('color2').setDescription('New second color, hex'))
        .addStringOption((o) => o.setName('logo').setDescription('Roblox image ID or link').setMaxLength(200))
    )
    .addSubcommand((s) =>
      s
        .setName('remove')
        .setDescription('Remove a team with an empty roster (history is kept)')
        .addStringOption((o) => o.setName('team').setDescription('Team').setRequired(true).setAutocomplete(true))
    ),

  new SlashCommandBuilder()
    .setName('rate')
    .setDescription("Staff: set a player's star rating for this season (counts toward the star cap)")
    .setContexts(InteractionContextType.Guild)
    .addNumberOption((o) => o.setName('stars').setDescription('0 to 5, half-star steps').setRequired(true).setMinValue(0).setMaxValue(5))
    .addUserOption((o) => o.setName('member').setDescription('Discord member (uses their linked Roblox account)'))
    .addStringOption((o) => o.setName('player').setDescription('Or a Roblox username')),

  new SlashCommandBuilder()
    .setName('check-setup')
    .setDescription("Admin: check the bot's roles, channels and storage")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  new SlashCommandBuilder()
    .setName('posts')
    .setDescription('Staff: choose where score graphics, recaps and draft pick cards are posted')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription('See what is on and where it goes'))
    .addSubcommand((s) => s.setName('preview').setDescription('See one, only you, without posting it').addStringOption(pictureOption))
    .addSubcommand((s) =>
      s
        .setName('on')
        .setDescription('Start posting in a channel')
        .addStringOption(whatOption)
        .addChannelOption((o) => o.setName('channel').setDescription('Where to post').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    )
    .addSubcommand((s) => s.setName('off').setDescription('Stop posting').addStringOption(whatOption)),

  new SlashCommandBuilder()
    .setName('channel-lock')
    .setDescription('Staff: channels that only hold posts from the game and the bot')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription('See which channels are locked'))
    .addSubcommand((s) => s.setName('lock').setDescription('Delete messages typed in a channel, except by staff').addChannelOption((o) => o.setName('channel').setDescription('Which channel').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((s) => s.setName('unlock').setDescription('Let people chat in a channel').addChannelOption((o) => o.setName('channel').setDescription('Which channel').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))),

  new SlashCommandBuilder()
    .setName('move-bars')
    .setDescription('Staff: the picture bar on every move in the transactions channel')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription('See if bars are on, and their background'))
    .addSubcommand((s) =>
      s
        .setName('on')
        .setDescription('Put a bar on every signing, draft pick, trade and release from now on')
        .addBooleanOption((o) => o.setName('signups').setDescription('Also post each new season sign-up (default yes)'))
    )
    .addSubcommand((s) => s.setName('off').setDescription('Go back to plain posts'))
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Add a background to the group a kind of move picks from at random')
        .addStringOption(whichMove)
        .addStringOption((o) => o.setName('background').setDescription('A built-in texture or picture').addChoices(...Object.entries(LOOKS).map(([value, name]) => ({ name, value }))))
        .addAttachmentOption((o) => o.setName('image').setDescription('Or your own picture, best at 1200 by 240 pixels'))
        .addBooleanOption((o) => o.setName('keep_colors').setDescription("Keep your picture's own colors instead of the team's (default no)"))
    )
    .addSubcommand((s) =>
      s
        .setName('remove')
        .setDescription('Take a background out of a group')
        .addStringOption(whichMove)
        .addStringOption((o) => o.setName('background').setDescription('Its name, as /move-bars status shows it').setRequired(true).setMaxLength(60))
    )
    .addSubcommand((s) => s.setName('reset').setDescription('Go back to the backgrounds the bars came with').addStringOption(moveOption))
    .addSubcommand((s) => s.setName('preview').setDescription('See samples, only you, without posting them').addStringOption(moveOption)),

  new SlashCommandBuilder()
    .setName('media')
    .setDescription('Staff: the media bot, which previews and recaps season games on its own')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription('See if it is on, and what it posted or skipped'))
    .addSubcommand((s) =>
      s
        .setName('on')
        .setDescription('Cover season games in a channel (test seasons and unscheduled games are left out)')
        .addChannelOption((o) => o.setName('channel').setDescription('Where to post').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    )
    .addSubcommand((s) => s.setName('off').setDescription('Stop covering games'))
    .addSubcommand((s) =>
      s
        .setName('preview')
        .setDescription('See one, only you, without posting it')
        .addStringOption((o) => o.setName('what').setDescription('Which post').setRequired(true).addChoices({ name: 'Recap after a game', value: 'recap' }, { name: 'Matchup before a game', value: 'matchup' }, { name: 'Weekly roundup', value: 'weekly' }, { name: 'Game of the Week', value: 'featured' }))
    )
    .addSubcommand((s) => s.setName('feature').setDescription('Choose the Game of the Week yourself').addStringOption((o) => o.setName('game').setDescription('The game. Leave empty to go back to the automatic pick').setAutocomplete(true)))
    .addSubcommand((s) => s.setName('post').setDescription('Post one finished game yourself, such as one it skipped').addStringOption((o) => o.setName('game').setDescription('The game').setRequired(true).setAutocomplete(true))),

  new SlashCommandBuilder()
    .setName('writers')
    .setDescription('Staff: the beat writers, whose posts wait for your OK')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription('See who is on, where they post and their latest drafts'))
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Choose where they post and where staff check their drafts')
        .addChannelOption((o) => o.setName('channel').setDescription('Where approved posts go').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addChannelOption((o) => o.setName('staff-channel').setDescription('A private channel for drafts').setRequired(true).addChannelTypes(ChannelType.GuildText))
    )
    .addSubcommand((s) => s.setName('on').setDescription('Turn a writer on').addStringOption(writerOption))
    .addSubcommand((s) => s.setName('off').setDescription('Turn a writer off').addStringOption(writerOption))
    .addSubcommand((s) => s.setName('preview').setDescription('See what one would write, only you, without posting it').addStringOption(writerOption))
    .addSubcommand((s) =>
      s
        .setName('leave-out')
        .setDescription('Keep a player out of Hot Mike\'s jokes and polls')
        .addStringOption((o) => o.setName('player').setDescription('Their Roblox username').setRequired(true).setMaxLength(20))
        .addBooleanOption((o) => o.setName('undo').setDescription('Allow it again'))
    ),

  new SlashCommandBuilder()
    .setName('devlog')
    .setDescription('Staff: read the next dev log entry, edit it, and post it when you like it')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addChannelOption((o) => o.setName('channel').setDescription('Dev channel to post in (remembered)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addIntegerOption((o) => o.setName('number').setDescription('Entry number (default: the next one)').setMinValue(1).setMaxValue(9999)),

  new SlashCommandBuilder()
    .setName('draft-pool')
    .setDescription('Staff: see or change who can be drafted')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addStringOption((o) => o.setName('who').setDescription('Leave empty to see the current choice').addChoices({ name: 'Any free agent', value: 'any' }, { name: 'Only players who linked their Discord', value: 'linked' }, { name: 'Only players who signed up', value: 'signups' })),

  new SlashCommandBuilder()
    .setName('free-agency')
    .setDescription('Staff: release everyone who was not drafted into free agency')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('open').setDescription('After the draft: see who would be released, then press the button'))
    .addSubcommand((s) => s.setName('status').setDescription('Is free agency open, and who is on waivers'))
    .addSubcommand((s) => s.setName('close').setDescription('Undo it, if you opened it too early')),

  new SlashCommandBuilder()
    .setName('waivers')
    .setDescription('Players who joined after the draft')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('list').setDescription('Who is on waivers, and the order teams pick in'))
    .addSubcommand((s) => s.setName('open').setDescription('Staff: let teams put in claims now. It happens by itself in the waiver week'))
    .addSubcommand((s) =>
      s
        .setName('settings')
        .setDescription('Staff: change the week claims open and how long they stay open')
        .addIntegerOption((o) => o.setName('week').setDescription('Week of the season').setMinValue(1).setMaxValue(52))
        .addIntegerOption((o) => o.setName('hours').setDescription('How long teams have to claim a player').setMinValue(1).setMaxValue(336))
    )
    .addSubcommand((s) => s.setName('clear').setDescription('Staff: let a player skip waivers and sign anywhere').addStringOption((o) => o.setName('player').setDescription('Who').setRequired(true).setAutocomplete(true))),

  new SlashCommandBuilder()
    .setName('history')
    .setDescription("Staff: count an old Roblox account's stats toward a player's new account")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('list').setDescription('See open requests and what is already combined'))
    .addSubcommand((s) => s.setName('approve').setDescription("Say yes to a player's request").addStringOption((o) => o.setName('player').setDescription('Their new username').setRequired(true).setMaxLength(20)).addStringOption(oldNameOption))
    .addSubcommand((s) => s.setName('decline').setDescription("Say no to a player's request").addStringOption((o) => o.setName('player').setDescription('Their new username').setRequired(true).setMaxLength(20)).addStringOption(oldNameOption))
    .addSubcommand((s) => s.setName('undo').setDescription('Separate two accounts again').addStringOption((o) => o.setName('old-name').setDescription('The old username').setRequired(true).setMaxLength(20))),

  new SlashCommandBuilder()
    .setName('signups')
    .setDescription('Staff: open, close and see season signups from the Front Office game')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('list').setDescription('See who signed up'))
    .addSubcommand((s) =>
      s
        .setName('open')
        .setDescription('Let players sign up')
        .addStringOption((o) => o.setName('season').setDescription('Season name (default: the last one, or Season 1). A new name starts a new list').setMaxLength(40))
    )
    .addSubcommand((s) => s.setName('owners').setDescription('Read who applied to own a team').addStringOption((o) => o.setName('player').setDescription('Show one application in full').setMaxLength(20)))
    .addSubcommand((s) => s.setName('close').setDescription('Stop signups and make the list the draft pool'))
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription("Sign up a player whose Roblox account can't link Discord")
        .addStringOption((o) => o.setName('player').setDescription('Roblox username').setRequired(true).setMaxLength(21))
        .addStringOption((o) => o.setName('position').setDescription('Where they want to play').setRequired(true).addChoices(...POSITIONS.map((p) => ({ name: p, value: p }))))
        .addStringOption((o) => o.setName('backup').setDescription('A second position').addChoices(...BACKUPS.map((p) => ({ name: p, value: p }))))
        .addBooleanOption((o) => o.setName('played_before').setDescription('Have they played in the league before? (default no)'))
    )
    .addSubcommand((s) =>
      s.setName('remove').setDescription('Take someone off the list').addStringOption((o) => o.setName('player').setDescription('Roblox username').setRequired(true).setMaxLength(20))
    )
    .addSubcommand((s) => s.setName('clear').setDescription('Empty the whole list (asks first, and can be undone)'))
    .addSubcommand((s) => s.setName('undo-clear').setDescription('Put back the list that was cleared last')),

  new SlashCommandBuilder()
    .setName('cap')
    .setDescription("Staff: set every team's star cap for the current season")
    .setContexts(InteractionContextType.Guild)
    .addNumberOption((o) => o.setName('stars').setDescription('Total stars a team may carry').setRequired(true).setMinValue(1).setMaxValue(1000)),

  config.leagueShort === 'FBL' ? guidesCommand :
  new SlashCommandBuilder()
    .setName('welcome')
    .setDescription('Admin: post or refresh the #getting-started welcome message')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName('post')
        .setDescription('Post it in a channel (or update the one already posted there)')
        .addChannelOption((o) => o.setName('channel').setDescription('Default: WELCOME_CHANNEL_ID, or this channel').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    )
    .addSubcommand((s) => s.setName('preview').setDescription('Show it only to you, without posting')),

  new SlashCommandBuilder()
    .setName('star-votes')
    .setDescription("Staff: the board's vote on every signed-up player's star rating")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription('Who may vote, and who still needs votes'))
    .addSubcommand((s) => s.setName('close').setDescription("End the vote: each player's average becomes their rating for the season"))
    .addSubcommand((s) => s.setName('reopen').setDescription('Let the board vote again. Every vote is kept')),

  new SlashCommandBuilder()
    .setName('draft-time')
    .setDescription('Staff: ask the team owners when they can draft, and see the times they share')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('open').setDescription('Ask in the Front Office, or change the days. Answers are kept')
      .addStringOption((o) => o.setName('first-day').setDescription('Like 2027-01-04. Default: today').setMaxLength(20))
      .addIntegerOption((o) => o.setName('days').setDescription('How many days to ask about, up to 7 (default)').setMinValue(1).setMaxValue(7))
      .addIntegerOption((o) => o.setName('hours').setDescription('How long the draft takes. Default: 2').setMinValue(1).setMaxValue(6)))
    .addSubcommand((s) => s.setName('status').setDescription('Who has answered, and the best times so far'))
    .addSubcommand((s) => s.setName('close').setDescription('Stop asking')
      .addStringOption((o) => o.setName('time').setDescription('When the draft is, like 2027-01-09 8:00 pm Eastern. Owners see it in the Front Office').setMaxLength(30))),

  new SlashCommandBuilder()
    .setName('lft')
    .setDescription('Free agents: post that you are looking for a team (once a week)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption(spotOption('position', 'The position you play', POSITIONS, true))
    .addStringOption(spotOption('backup', 'Another position you can play', BACKUPS))
    .addStringOption((o) => o.setName('show').setDescription('What to show off. Default: career').addChoices(...Object.entries(SHOWS).map(([value, name]) => ({ name, value }))))
    .addStringOption(noteOption),

  new SlashCommandBuilder()
    .setName('lfp')
    .setDescription("Owners and coaches: post that your team is looking for players (once a day)")
    .setContexts(InteractionContextType.Guild)
    .addStringOption(spotOption('need', 'A position you need', BACKUPS, true))
    .addStringOption(spotOption('need2', 'Another position', BACKUPS))
    .addStringOption(spotOption('need3', 'Another position', BACKUPS))
    .addStringOption(noteOption)
    .addStringOption(myTeamOption),

  new SlashCommandBuilder()
    .setName('trade-block')
    .setDescription('Players that teams are open to trading')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('add').setDescription('Owners and coaches: put one of your players on the block').addStringOption((o) => o.setName('player').setDescription('Your player').setRequired(true).setAutocomplete(true)).addStringOption((o) => o.setName('message').setDescription('What you want back, no links').setMaxLength(NOTE_MAX)))
    .addSubcommand((s) => s.setName('remove').setDescription('Owners and coaches: take one of your players off the block').addStringOption((o) => o.setName('player').setDescription('Your player').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('list').setDescription('Show everybody on the block')),

  new SlashCommandBuilder()
    .setName('portal')
    .setDescription('Staff: the Transfer Portal')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) => s.setName('status').setDescription('Where posts go and how many are up'))
    .addSubcommand((s) => s.setName('remove').setDescription('Take a post down, in the game and in Discord').addStringOption((o) => o.setName('post').setDescription('Which post').setRequired(true).setAutocomplete(true))),
].map((c) => c.toJSON());
if (config.playGames) commandDefinitions.push(...PLAY_COMMANDS);
if (config.advancedStats) commandDefinitions.push(...ANALYTICS_COMMANDS);
if (config.leagueShort === 'FBL') {
  commandDefinitions.push(
    ...[
      new SlashCommandBuilder()
        .setName('myroles')
        .setDescription('Already linked? Get your roles back, for example after you left and came back')
        .setContexts(InteractionContextType.Guild),
      new SlashCommandBuilder()
        .setName('verification')
        .setDescription('Staff: let /link give the verified role and nickname')
        .setContexts(InteractionContextType.Guild)
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addSubcommand((s) => s.setName('status').setDescription('Is it on, and is anything in the way'))
        .addSubcommand((s) => s.setName('on').setDescription('Start giving the role to everyone who links')
          .addRoleOption((o) => o.setName('role').setDescription('The verified role').setRequired(true))
          .addRoleOption((o) => o.setName('remove').setDescription('A role to take off, if new members get an unverified one'))
          .addBooleanOption((o) => o.setName('nicknames').setDescription('Set nicknames to Roblox names. Default: yes')))
        .addSubcommand((s) => s.setName('catch-up').setDescription('Give the role to everyone who linked before'))
        .addSubcommand((s) => s.setName('off').setDescription('Stop. Nobody loses a role')),
    ].map((c) => c.toJSON())
  );
}
