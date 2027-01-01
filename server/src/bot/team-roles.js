// Team roles in Discord. They always follow the league as it is now: whoever is on a team's roster or owns it has its
// role, and nobody keeps the role of a team they've left. Roles are found by the team's name.
import { config } from '../config.js';

/**
 * Put one person's roles right, by Roblox ID or username. Returns { notes, changed }: notes are for staff, in words.
 * linked is false for somebody who hasn't linked Discord, whose roles the bot can't touch.
 */
export async function syncTeamRoles(guild, { league, linking }, { robloxUserId, name } = {}) {
  const none = { notes: [], changed: 0, linked: false };
  if (!guild || !(robloxUserId || name)) return none;
  const link = robloxUserId ? await linking.getLinkByRoblox(String(robloxUserId)) : await linking.getLinkByUsername(name);
  if (!link) return none;
  const done = { notes: [], changed: 0, linked: true };
  const member = await guild.members.fetch({ user: link.discordUserId, force: true }).catch(() => null); // their roles as they are now, not as remembered
  if (!member) return done;

  // Somebody with an alt has both accounts' teams.
  const teams = new Set();
  for (const l of await linking.getLinksByDiscord(link.discordUserId)) for (const t of await league.teamsOf(l)) teams.add(t.name);
  const want = new Set(teams);
  const drop = new Set((await league.listTeams()).map((t) => t.name).filter((n) => !teams.has(n)));
  if (config.freeAgentRoleName) (teams.size ? drop : want).add(config.freeAgentRoleName);
  if (config.signedRoleName) (teams.size ? want : drop).add(config.signedRoleName);

  const byName = (n) => guild.roles.cache.find((r) => r.name === n);
  for (const [op, names] of [['remove', drop], ['add', want]]) {
    for (const n of names) {
      const role = byName(n);
      if (!role) {
        if (teams.has(n)) done.notes.push(`No "${n}" role in this server yet`);
        continue;
      }
      if (member.roles.cache.has(role.id) === (op === 'add')) continue;
      try {
        await member.roles[op](role, `${config.leagueShort} roster move`);
        done.changed++;
      } catch {
        done.notes.push(`Couldn't update the "${n}" role (move the bot's role above it)`);
      }
    }
  }
  return done;
}
