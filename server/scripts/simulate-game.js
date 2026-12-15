// Pretends to be a Roblox game server so you can test without Studio.
// Usage: npm run simulate-game -- <robloxUserId> <robloxUsername>
// It asks for a code, prints it, then waits until you run /link CODE in Discord.
import 'dotenv/config';

const [robloxUserId = '1', robloxUsername = 'Roblox'] = process.argv.slice(2);
const base = process.env.SIM_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const headers = { 'Content-Type': 'application/json', 'X-FBL-Game-Key': process.env.GAME_API_KEY || '' };

const res = await fetch(`${base}/v1/link/code`, { method: 'POST', headers, body: JSON.stringify({ robloxUserId, robloxUsername }) });
const body = await res.json();
if (!res.ok) {
  console.error(`Server said ${res.status}:`, body);
  process.exit(1);
}
if (body.status === 'linked') {
  console.log(`${robloxUsername} is already linked to Discord user ${body.link.discordUsername}.`);
  process.exit(0);
}
console.log(`\n  Link code for ${robloxUsername}:  ${body.code}   (expires in ${Math.round(body.ttlSeconds / 60)} min)\n`);
console.log(`  Now run  /link ${body.code}  in your test Discord server. Waiting...`);

const deadline = body.expiresAt;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 3000));
  const s = await fetch(`${base}/v1/link/status?ids=${robloxUserId}`, { headers }).then((r) => r.json());
  const st = s.statuses?.[robloxUserId];
  if (st?.linked) {
    console.log(`\n  Linked to Discord user "${st.discordUsername}" as ${st.linkType}.`);
    process.exit(0);
  }
}
console.log('Code expired.');
