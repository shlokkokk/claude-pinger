import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyDiscordSignature,
  buildTelemetryEmbed,
  buildControlComponents,
  buildQueueComponents,
  buildQueueEmbed,
  buildContextualAlert,
  buildTaskScheduledCard,
  buildTaskExecutedCard,
  buildTaskCompletedDisabledCard,
  buildDigestEmbed,
  COMMANDS_REGISTRY,
  buildCommandOverviewEmbed,
  buildCommandDetailEmbed,
  buildCommandComponents,
  getDiscordCommandDefinitions,
  registerDiscordSlashCommands,
  DISCORD_COLORS
} from '../src/discord.js';
import { sendNotification, pingClaudeAccount } from '../src/index.js';

describe('Discord Bot & Interactions Engine', () => {
  const sampleAccounts = [
    { id: 1, name: 'shlokshah412', keyLength: 131, themeColor: '#00f2fe' },
    { id: 2, name: 'pcgpt', keyLength: 131, themeColor: '#c084fc' }
  ];

  test('verifyDiscordSignature rejects missing parameters', async () => {
    assert.equal(await verifyDiscordSignature(null, 'sig', 'time', 'body'), false);
    assert.equal(await verifyDiscordSignature('pubkey', null, 'time', 'body'), false);
    assert.equal(await verifyDiscordSignature('pubkey', 'sig', null, 'body'), false);
    assert.equal(await verifyDiscordSignature('pubkey', 'sig', 'time', null), false);
  });

  test('verifyDiscordSignature rejects invalid signatures', async () => {
    // Valid 32-byte hex key and 64-byte hex sig
    const fakeKey = '0'.repeat(64);
    const fakeSig = '0'.repeat(128);
    const result = await verifyDiscordSignature(fakeKey, fakeSig, '1234567890', '{"type":1}');
    assert.equal(result, false);
  });

  test('buildTelemetryEmbed contains clean, non-AI-slop executive format', () => {
    const embed = buildTelemetryEmbed(sampleAccounts, 'BOM', { active: 1, completed: 5 }, { hasActiveAlarm: true, earliestTimestamp: Date.now() + 60000 });
    assert.equal(embed.title, 'Edge Control Deck');
    assert.equal(embed.color, DISCORD_COLORS.TELEMETRY);
    assert.ok(embed.fields.some(f => f.name.includes('shlokshah412')));
    assert.ok(embed.fields.some(f => f.name.includes('pcgpt')));
    assert.ok(embed.fields.some(f => f.value.includes('BOM')));
    // Check absence of AI-slop emojis in author and title
    assert.ok(!embed.title.includes('⚡'));
    assert.ok(!embed.title.includes('🤖'));
    assert.ok(!embed.title.includes('🚀'));
  });

  test('buildControlComponents generates non-redundant action buttons', () => {
    const rows = buildControlComponents(sampleAccounts, true);
    assert.equal(rows.length, 3);

    // Row 1: Native String Select Menu with Checkboxes
    const selectMenu = rows[0].components[0];
    assert.equal(selectMenu.type, 3);
    assert.equal(selectMenu.custom_id, 'select_ping_accounts');
    assert.ok(selectMenu.options.some(o => o.value === 'all'));
    assert.ok(selectMenu.options.some(o => o.value === '1' && o.label === 'shlokshah412'));
    assert.ok(selectMenu.options.some(o => o.value === '2' && o.label === 'pcgpt'));

    // Row 2: Queue controls
    const r2 = rows[1].components;
    assert.ok(r2.some(b => b.custom_id === 'open_schedule_modal'));
    assert.ok(r2.some(b => b.custom_id === 'view_queue'));
    assert.ok(r2.some(b => b.custom_id === 'force_run_next' && b.disabled === false));
    assert.ok(r2.some(b => b.custom_id === 'prompt_clean_chats'));
    assert.ok(r2.some(b => b.custom_id === 'prompt_clear_history'));

    // Row 3: Link & control buttons
    const r3 = rows[2].components;
    assert.ok(r3.some(b => b.custom_id === 'refresh_status'));
    assert.ok(r3.some(b => b.style === 5 && b.url.includes('workers.dev')));
  });

  test('buildQueueComponents generates dedicated queue management buttons', () => {
    const rows = buildQueueComponents(sampleAccounts, true, true);
    assert.equal(rows.length, 2);

    const r1 = rows[0].components;
    assert.ok(r1.some(b => b.custom_id === 'open_schedule_modal'));
    assert.ok(r1.some(b => b.custom_id === 'force_run_next' && b.disabled === false));
    assert.ok(r1.some(b => b.custom_id === 'prompt_clear_history' && b.disabled === false));
    assert.ok(r1.some(b => b.custom_id === 'refresh_status'));
    assert.ok(r1.some(b => b.custom_id === 'view_queue'));

    const r2 = rows[1].components;
    assert.ok(r2.some(b => b.style === 5 && b.url.includes('workers.dev')));
  });

  test('buildContextualAlert does NOT attach redundant Ping Now button on success', () => {
    const alert = buildContextualAlert('task_completed', {
      accountName: 'shlokshah412',
      accountId: 1,
      prompt: 'Review commit diff',
      url: 'https://claude.ai/chat/sample-uuid',
      pageTitle: 'Summary ready',
      responseSnippet: 'I reviewed the diff and all changes look clean.',
      hasMoreQueuedTasks: false
    });

    assert.equal(alert.embed.title, '[TASK COMPLETED] shlokshah412');
    assert.equal(alert.embed.color, DISCORD_COLORS.SUCCESS);

    const buttons = alert.components[0].components;
    // Verify NO "Ping Now" button exists
    assert.ok(!buttons.some(b => b.label && b.label.toLowerCase().includes('ping now')));
    assert.ok(buttons.some(b => b.label === 'Open Claude Chat'));
    assert.ok(buttons.some(b => b.label === 'Web Dashboard'));

    // Verify Chat Title and Claude Response Preview exist
    assert.ok(alert.embed.fields.some(f => f.name === 'Chat Title'));
    assert.ok(alert.embed.fields.some(f => f.name === 'Claude Response Preview'));
    assert.ok(!alert.embed.fields.some(f => f.name === 'Thread Title'));
    assert.ok(!alert.embed.fields.some(f => f.name === 'Claude Chat Link'));
  });

  test('buildContextualAlert attaches Update Session Key modal button on session_expired', () => {
    const alert = buildContextualAlert('session_expired', {
      accountName: 'shlokshah412',
      accountId: 1
    });

    assert.equal(alert.embed.title, '[SESSION EXPIRED] shlokshah412');
    assert.equal(alert.embed.color, DISCORD_COLORS.ERROR);

    const buttons = alert.components[0].components;
    assert.ok(buttons.some(b => b.custom_id === 'open_session_modal_1' && b.label === 'Update Session Key'));
    assert.ok(buttons.some(b => b.custom_id === 'verify_session_1'));
  });

  test('buildContextualAlert attaches Force Run Next Task only when pending tasks exist', () => {
    const alertWithMore = buildContextualAlert('task_completed', {
      accountName: 'shlokshah412',
      accountId: 1,
      prompt: 'Review commit diff',
      url: 'https://claude.ai/chat/sample-uuid',
      pageTitle: 'Summary ready',
      hasMoreQueuedTasks: true
    });
    const buttonsWithMore = alertWithMore.components[0].components;
    assert.ok(buttonsWithMore.some(b => b.custom_id === 'force_run_next'));

    const alertWithoutMore = buildContextualAlert('task_completed', {
      accountName: 'shlokshah412',
      accountId: 1,
      prompt: 'Review commit diff',
      url: 'https://claude.ai/chat/sample-uuid',
      pageTitle: 'Summary ready',
      hasMoreQueuedTasks: false
    });
    const buttonsWithoutMore = alertWithoutMore.components[0].components;
    assert.ok(!buttonsWithoutMore.some(b => b.custom_id === 'force_run_next'));
  });

  test('buildContextualAlert attaches Retry button on failure', () => {
    const alert = buildContextualAlert('task_failed', {
      accountName: 'pcgpt',
      accountId: 2,
      prompt: 'Continue test',
      error: 'Navigation timeout',
      taskId: 'task_123'
    });

    assert.equal(alert.embed.title, '[TASK FAILED] pcgpt');
    assert.equal(alert.embed.color, DISCORD_COLORS.WARNING);

    const buttons = alert.components[0].components;
    assert.ok(buttons.some(b => b.custom_id === 'retry_task_task_123'));
    assert.ok(buttons.some(b => b.label === 'Web Dashboard'));
  });

  test('buildTaskScheduledCard generates interactive snooze and edit buttons', () => {
    const card = buildTaskScheduledCard({
      id: 'task_abc_123',
      prompt: 'Check CI pipeline status',
      chatUrl: 'https://claude.ai/chat/sample-uuid',
      targetTimestamp: Date.now() + 3600000
    }, sampleAccounts[0]);

    assert.equal(card.embed.title, '[TASK SCHEDULED] shlokshah412');
    assert.equal(card.embed.color, DISCORD_COLORS.SUCCESS);

    const buttons = card.components[0].components;
    assert.ok(buttons.some(b => b.custom_id === 'snooze_task_task_abc_123_1h' && b.label === '+1h Snooze'));
    assert.ok(!buttons.some(b => b.custom_id?.includes('5h')));
    assert.ok(buttons.some(b => b.custom_id === 'edit_prompt_task_abc_123' && b.label === 'Edit Prompt'));
    assert.ok(buttons.some(b => b.custom_id === 'force_run_task_task_abc_123' && b.label === 'Run Now'));
    assert.ok(buttons.some(b => b.label === 'Open Claude Chat'));
  });

  test('buildTaskExecutedCard retires action buttons and displays running state', () => {
    const card = buildTaskExecutedCard({
      id: 'task_abc_123',
      prompt: 'Check CI pipeline status',
      chatUrl: 'https://claude.ai/chat/sample-uuid'
    }, sampleAccounts[0]);

    assert.equal(card.embed.title, '[TASK RUNNING] shlokshah412');
    assert.equal(card.embed.color, DISCORD_COLORS.TELEMETRY);

    // Verify all action buttons are stripped
    const buttons = card.components[0].components;
    assert.ok(!buttons.some(b => b.custom_id?.includes('snooze')));
    assert.ok(!buttons.some(b => b.custom_id?.includes('edit_prompt')));
    assert.ok(!buttons.some(b => b.custom_id?.includes('force_run')));
    assert.ok(buttons.some(b => b.label === 'Open Claude Chat'));
    assert.ok(buttons.some(b => b.label === 'Web Dashboard'));
  });

  test('buildTaskCompletedDisabledCard retires action buttons for completed tasks', () => {
    const card = buildTaskCompletedDisabledCard({
      id: 'task_abc_123',
      chatUrl: 'https://claude.ai/chat/sample-uuid'
    }, sampleAccounts[1]);

    assert.equal(card.embed.title, '[TASK COMPLETED] pcgpt');
    assert.equal(card.embed.color, DISCORD_COLORS.SUCCESS);

    const buttons = card.components[0].components;
    assert.ok(!buttons.some(b => b.custom_id?.includes('snooze')));
    assert.ok(!buttons.some(b => b.custom_id?.includes('edit_prompt')));
    assert.ok(!buttons.some(b => b.custom_id?.includes('force_run')));
    assert.ok(buttons.some(b => b.label === 'Open Claude Chat'));
  });

  test('buildDigestEmbed compiles executive daily briefing', () => {
    const digest = buildDigestEmbed(sampleAccounts, {
      1: [{ status: 'queued' }],
      2: [{ status: 'completed' }, { status: 'completed' }]
    });

    assert.equal(digest.title, 'Autopilot Status & Rolling Limit Briefing');
    assert.equal(digest.color, DISCORD_COLORS.TELEMETRY);
    assert.ok(digest.fields.some(f => f.name === 'Account Health'));
    assert.ok(digest.fields.some(f => f.value.includes('shlokshah412')));
    assert.ok(digest.fields.some(f => f.value.includes('1` pending tasks')));
  });

  test('sendNotification safely runs with TELEGRAM_BOT_TOKEN without ReferenceError and dispatches task_completed', async () => {
    let capturedUrl = null;
    let capturedBody = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      capturedUrl = url;
      capturedBody = options?.body;
      return {
        ok: true,
        status: 200,
        text: async () => '{"id":"mock_msg_id"}'
      };
    };

    try {
      const mockEnv = {
        TELEGRAM_BOT_TOKEN: 'mock_tg_token',
        TELEGRAM_CHAT_ID: 'mock_chat_id',
        DISCORD_BOT_TOKEN: 'mock_bot_token',
        DISCORD_CHANNEL_TASKS: '1565106148820910163'
      };

      // Must NOT throw ReferenceError: tgChatId is not defined
      await assert.doesNotReject(async () => {
        await sendNotification(mockEnv, {
          type: 'task_completed',
          accountName: 'pcgpt',
          accountId: 2,
          prompt: 'Execute code audit and report status',
          url: 'https://claude.ai/chat/mock-uuid',
          pageTitle: 'Code audit complete',
          fullResponse: 'Line 1: ok. Line 2: ok. All systems are green and functioning seamlessly across all edge locations.',
          taskId: 'task_unit_test'
        });
      });

      assert.ok(capturedUrl?.includes('1565106148820910163'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('pingSpecificAccount and pingClaudeAccount prioritize dynamic KV session key override over static env', async () => {
    let capturedBody = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      capturedBody = options?.body;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          url: 'https://claude.ai/chat/mock',
          pageTitle: 'Claude Chat',
          accountSnippet: 'pcgpt'
        })
      };
    };

    try {
      const mockEnv = {
        CLAUDE_SESSION_KEY_2: 'sk-ant-sid01-stale-env-key-12345',
        CLAUDE_ACCOUNT_NAME_2: 'pcgpt',
        BROWSERLESS_TOKEN: 'mock_browserless_token',
        TASK_QUEUE: {
          get: async (key) => {
            if (key === 'account_session_key_2') return 'sk-ant-sid02-fresh-kv-key-67890';
            return null;
          },
          put: async () => {},
          delete: async () => {}
        }
      };

      const result = await pingClaudeAccount(mockEnv, 'pcgpt', mockEnv.CLAUDE_SESSION_KEY_2, null, 2);
      assert.ok(result.success);
      assert.ok(capturedBody?.includes('sk-ant-sid02-fresh-kv-key-67890'), 'Should send fresh KV key to Browserless, not stale env key');
      assert.ok(!capturedBody?.includes('sk-ant-sid01-stale-env-key-12345'), 'Must NOT send stale env key');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('COMMANDS_REGISTRY contains comprehensive command metadata without missing fields', () => {
    assert.ok(COMMANDS_REGISTRY.status);
    assert.ok(COMMANDS_REGISTRY.ping);
    assert.ok(COMMANDS_REGISTRY.schedule);
    assert.ok(COMMANDS_REGISTRY.queue_list);
    assert.ok(COMMANDS_REGISTRY.queue_add);
    assert.ok(COMMANDS_REGISTRY.queue_run);
    assert.ok(COMMANDS_REGISTRY.queue_clear);
    assert.ok(COMMANDS_REGISTRY.digest);
    assert.ok(COMMANDS_REGISTRY.controls);

    for (const [key, cmd] of Object.entries(COMMANDS_REGISTRY)) {
      assert.equal(cmd.id, key);
      assert.ok(cmd.name);
      assert.ok(cmd.syntax);
      assert.ok(cmd.category);
      assert.ok(cmd.summary);
      assert.ok(cmd.description);
      assert.ok(Array.isArray(cmd.parameters));
      assert.ok(Array.isArray(cmd.workflow));
      assert.ok(Array.isArray(cmd.edgeCases));
    }
  });

  test('buildCommandOverviewEmbed formats clean, spacious directory without compacted walls of text', () => {
    const embed = buildCommandOverviewEmbed();
    assert.equal(embed.title, 'AUTOPILOT COMMAND DIRECTORY');
    assert.equal(embed.color, DISCORD_COLORS.TELEMETRY);
    assert.ok(embed.description.includes('Operations Manual') || embed.description.includes('Core documentation'));
    assert.ok(embed.fields.some(f => f.name.includes('KEEP-ALIVE') && f.value.includes('/ping')));
    assert.ok(embed.fields.some(f => f.name.includes('TASK AUTOPILOT') && f.value.includes('/schedule')));
    assert.ok(embed.fields.some(f => f.name.includes('INTERACTIVE CONTROLS')));
  });

  test('buildCommandDetailEmbed renders full specification with syntax, workflow, and edge cases', () => {
    const detail = buildCommandDetailEmbed('ping');
    assert.ok(detail.title.includes('/PING'));
    assert.equal(detail.color, DISCORD_COLORS.TELEMETRY);
    assert.ok(detail.fields.some(f => f.name === 'SYNTAX & USAGE' && f.value.includes('/ping')));
    assert.ok(detail.fields.some(f => f.name === 'PARAMETERS & INPUTS'));
    assert.ok(detail.fields.some(f => f.name === 'EDGE EXECUTION WORKFLOW'));
    assert.ok(detail.fields.some(f => f.name === 'EDGE CASES & SAFEGUARDS' && f.value.includes('Duplicate Chat Cleanup')));
  });

  test('buildCommandComponents provides String Select Menu and interactive navigation buttons', () => {
    const [selectRow, navRow] = buildCommandComponents('ping');
    assert.equal(selectRow.type, 1);
    const selectMenu = selectRow.components[0];
    assert.equal(selectMenu.type, 3);
    assert.equal(selectMenu.custom_id, 'select_command_guide');
    assert.ok(selectMenu.options.length >= 9);
    assert.ok(selectMenu.options.some(o => o.value === 'ping' && o.default === true));

    assert.equal(navRow.type, 1);
    assert.ok(navRow.components.some(b => b.custom_id === 'cmd_guide_all'));
    assert.ok(navRow.components.some(b => b.custom_id === 'refresh_status'));
    assert.ok(navRow.components.some(b => b.custom_id === 'view_queue'));
    assert.ok(navRow.components.some(b => b.style === 5 && b.url.includes('workers.dev')));
  });

  test('getDiscordCommandDefinitions returns complete payload matching Discord API spec', () => {
    const definitions = getDiscordCommandDefinitions();
    assert.ok(Array.isArray(definitions));
    assert.ok(definitions.length >= 6);

    const names = definitions.map(d => d.name);
    assert.ok(names.includes('commands'));
    assert.ok(names.includes('status'));
    assert.ok(names.includes('ping'));
    assert.ok(names.includes('queue'));
    assert.ok(names.includes('schedule'));
    assert.ok(names.includes('digest'));

    const cmdGuide = definitions.find(d => d.name === 'commands');
    assert.ok(cmdGuide.options);
    const cmdOpt = cmdGuide.options.find(o => o.name === 'command');
    assert.equal(cmdOpt.type, 3);
    assert.equal(cmdOpt.autocomplete, true);

    const queueCmd = definitions.find(d => d.name === 'queue');
    assert.ok(queueCmd.options.some(sub => sub.name === 'list'));
    assert.ok(queueCmd.options.some(sub => sub.name === 'run'));
    assert.ok(queueCmd.options.some(sub => sub.name === 'clear'));
    assert.ok(queueCmd.options.some(sub => sub.name === 'add'));
  });

  test('registerDiscordSlashCommands handles missing credentials cleanly', async () => {
    const res = await registerDiscordSlashCommands({});
    assert.equal(res.success, false);
    assert.ok(res.error.includes('DISCORD_BOT_TOKEN'));
  });

  test('registerDiscordSlashCommands performs REST PUT calls with mocked fetch', async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        status: 200,
        json: async () => [{ id: 'mock_cmd_1', name: 'commands' }]
      };
    };

    try {
      const mockEnv = {
        DISCORD_BOT_TOKEN: 'mock_token',
        DISCORD_APP_ID: 'mock_app_123',
        DISCORD_GUILD_ID: 'mock_guild_456'
      };

      const result = await registerDiscordSlashCommands(mockEnv);
      assert.equal(result.success, true);
      assert.equal(result.appId, 'mock_app_123');
      assert.equal(calls.length, 2); // 1 guild PUT, 1 global PUT
      assert.ok(calls[0].url.includes('/guilds/mock_guild_456/commands'));
      assert.ok(calls[1].url.includes('/applications/mock_app_123/commands'));
      assert.equal(calls[0].opts.method, 'PUT');
      assert.equal(calls[0].opts.headers.Authorization, 'Bot mock_token');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
