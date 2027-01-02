// /analytics: shot and save maps, usage, best duos, trios and lines, and one player against another.
// Only registered when ADVANCED_STATS is on.
import { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder, escapeMarkdown as esc } from 'discord.js';
import { LeagueError } from '../league.js';
import { theme } from './theme.js';

const nameOption = (o, name, what) => o.setName(name).setDescription(what).setRequired(true).setMaxLength(40).setAutocomplete(true);

export const ANALYTICS_COMMANDS = [
  new SlashCommandBuilder().setName('analytics').setDescription('Advanced stats: shot maps, usage, best duos and matchups').setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('player').setDescription("A player's shot map or save map, and their advanced stats")
      .addStringOption((o) => nameOption(o, 'player', 'Who'))
      .addStringOption((o) => o.setName('map').setDescription('Default: whichever they do more').addChoices({ name: 'Shot map', value: 'shots' }, { name: 'Save map', value: 'saves' })))
    .addSubcommand((s) => s.setName('best').setDescription('The best duos, trios or full lines by plus/minus')
      .addIntegerOption((o) => o.setName('group').setDescription('Default: duos').addChoices({ name: 'Duos', value: 2 }, { name: 'Trios', value: 3 }, { name: 'Full lines with the keeper', value: 4 })))
    .addSubcommand((s) => s.setName('usage').setDescription("Who runs their team's offense"))
    .addSubcommand((s) => s.setName('matchup').setDescription('How two players do against each other')
      .addStringOption((o) => nameOption(o, 'player', 'First player'))
      .addStringOption((o) => nameOption(o, 'against', 'Second player'))),
].map((c) => c.toJSON());

const plus = (v) => (v > 0 ? `+${v}` : String(v));
const embed = (title) => new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  ADVANCED ANALYTICS` }).setTitle(title).setFooter({ text: theme.footer });

/** A player's numbers, one line each. Only what there is. */
export function playerLines(p) {
  const out = [];
  const add = (name, text) => out.push(`**${name}** ${text}`);
  if (p.usage) add('Usage', `${p.usage.usg}% of the team's shots and turnovers, ${p.usage.assists}% of its assists`);
  if (p.shooting) add('Shooting', `${p.shooting.goals} goals on ${p.shooting.shots} shots, ${plus(p.shooting.over)} over expected, difficulty ${p.shooting.difficulty}`);
  if (p.pressure?.tight) add('Under pressure', `${p.pressure.tight.pct}% on ${p.pressure.tight.shots} shots${p.pressure.open ? `, ${p.pressure.open.pct}% when open` : ''}`);
  if (p.keeping) add('In goal', `${p.keeping.savePct}% saved, ${plus(p.keeping.prevented)} goals prevented`);
  if (p.lockdown) add('Lockdown rating', `${p.lockdown.rating} (50 is average), shooters score ${p.lockdown.pct}% against them`);
  if (p.plusMinus) add('Plus/minus', `${plus(p.plusMinus.perGame)} per game, ${plus(p.plusMinus.total)} in all`);
  return out;
}

export function createAnalyticsBot({ analytics, drawing, logger = console }) {
  // Without a picture (no Chromium, or too little memory) the words still go out.
  const picture = (make) => make().catch((err) => void logger.warn(`[analytics] picture: ${err.message}`));
  const post = (e, file) => ({ embeds: [file ? e.setImage('attachment://analytics.png') : e], files: file ? [{ attachment: file, name: 'analytics.png' }] : [], allowedMentions: { parse: [] } });

  async function answer(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'usage') {
      const a = await analytics.players();
      const file = await picture(() => drawing.usage(a));
      const top = a.players.filter((r) => r.usage).sort((x, y) => y.usage.usg - x.usage.usg).slice(0, 10);
      if (!top.length) throw new LeagueError('no_stats', `Nobody has played ${a.min.usage} minutes this season yet.`);
      return post(embed('Who runs the offense').setDescription(file ? null : top.map((r, i) => `${i + 1}. **${esc(r.name)}** ${r.usage.usg}%`).join('\n')), file);
    }
    if (sub === 'best') {
      const c = await analytics.combos({ size: interaction.options.getInteger('group') ?? 2 });
      if (!c.combos.length) throw new LeagueError('no_stats', `No group has played ${c.minutes} minutes together in a tracked game this season yet.`);
      const file = await picture(() => drawing.combos(c));
      return post(embed(`Best ${{ 2: 'duos', 3: 'trios', 4: 'lines' }[c.size]}`).setDescription(file ? null : c.combos.slice(0, 8).map((r, i) => `${i + 1}. **${r.players.map(esc).join(', ')}** ${plus(r.perGame)} per game`).join('\n')), file);
    }
    if (sub === 'matchup') {
      const m = await analytics.matchup({ a: interaction.options.getString('player', true), b: interaction.options.getString('against', true) });
      if (m.a.name === m.b.name) throw new LeagueError('bad_request', 'Pick two different players.');
      const lines = [m.aShooting, m.bShooting].flatMap((x) => [
        x.inGoal && `**${esc(x.shooter)}** has ${x.inGoal.goals} goals on ${x.inGoal.shots} shots with **${esc(x.other)}** in goal (${plus(x.inGoal.over)} over expected).`,
        x.guardedBy && `**${esc(x.shooter)}** has ${x.guardedBy.goals} goals on ${x.guardedBy.shots} shots with **${esc(x.other)}** as the closest defender (${plus(x.guardedBy.over)} over expected).`,
      ]).filter(Boolean);
      return post(embed(`${esc(m.a.name)} vs ${esc(m.b.name)}`).setDescription(lines.join('\n\n') || "They haven't faced each other in a tracked game this season."));
    }
    const p = await analytics.player({ name: interaction.options.getString('player', true) });
    const kind = interaction.options.getString('map') ?? ((p.keeping?.shots ?? 0) > (p.shooting?.shots ?? 0) ? 'saves' : 'shots');
    const file = await picture(() => drawing.map(p, kind));
    const text = [p.tags.length ? p.tags.map((t) => `\`${t}\``).join(' ') : null, ...playerLines(p)].filter(Boolean).join('\n');
    return post(embed(esc(p.name)).setDescription(text || "Not enough minutes for advanced stats yet."), file);
  }

  return {
    async command(interaction) {
      await interaction.deferReply();
      try {
        return await interaction.editReply(await answer(interaction));
      } catch (err) {
        if (!(err instanceof LeagueError)) throw err;
        await interaction.deleteReply().catch(() => {});
        return interaction.followUp({ content: err.message, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      }
    },
    async autocomplete(interaction) {
      const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
      const names = (await analytics.players()).players.map((p) => p.name).filter((n) => n.toLowerCase().includes(typed)).slice(0, 25);
      await interaction.respond(names.map((n) => ({ name: n, value: n })));
    },
  };
}
