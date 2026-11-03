/**
 * Claude Pulse - Discord Slash Command Registration Tool
 *
 * Can trigger registration either:
 * 1. By invoking the live Cloudflare Worker endpoint /api/discord/register-commands
 * 2. Or directly via Discord REST API using DISCORD_BOT_TOKEN and DISCORD_APP_ID / DISCORD_GUILD_ID
 */

import { getDiscordCommandDefinitions } from '../src/discord.js';

const WORKER_URL = process.env.WORKER_URL || 'https://claude-pinger.claude-pinger.workers.dev';

async function registerViaWorker() {
  console.log(`[Discord Registration] Triggering registration via worker: ${WORKER_URL}/api/discord/register-commands ...`);
  try {
    const res = await fetch(`${WORKER_URL}/api/discord/register-commands`);
    const data = await res.json();
    console.log('[Discord Registration] Worker response status:', res.status);
    console.log(JSON.stringify(data, null, 2));
    if (res.ok && data.success) {
      console.log('[Discord Registration] Successfully registered Discord slash commands via worker!');
      return true;
    }
  } catch (err) {
    console.warn('[Discord Registration] Worker call error:', err.message);
  }
  return false;
}

async function registerDirectly() {
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const appId = process.env.DISCORD_APP_ID;
  const guildId = process.env.DISCORD_GUILD_ID;

  if (!botToken || !appId) {
    console.log('[Discord Registration] DISCORD_BOT_TOKEN or DISCORD_APP_ID not in local environment. Use worker endpoint.');
    return false;
  }

  const commands = getDiscordCommandDefinitions();
  console.log(`[Discord Registration] Registering ${commands.length} commands directly with Discord REST API...`);

  if (guildId) {
    console.log(`[Discord Registration] Registering to Guild ${guildId} (Instant propagation)...`);
    const gRes = await fetch(`https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bot ${botToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(commands)
    });
    console.log('Guild result status:', gRes.status, await gRes.json());
  }

  console.log(`[Discord Registration] Registering globally to Application ${appId}...`);
  const globalRes = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bot ${botToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });
  console.log('Global result status:', globalRes.status, await globalRes.json());
}

async function main() {
  const success = await registerViaWorker();
  if (!success) {
    await registerDirectly();
  }
}

main().catch(console.error);

