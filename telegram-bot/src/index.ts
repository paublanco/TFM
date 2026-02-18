import { Telegraf } from 'telegraf';
import { message } from 'telegraf/filters';
import { env } from './config/environment';
import { logger } from './config/logger';

const bot = new Telegraf(env.TELEGRAM_BOT_TOKEN);

// Store active users (in memory - NOT suitable for production)
// TODO: Implement database persistence (PostgreSQL, MongoDB, or SQLite)
// for production deployments to survive restarts and scale horizontally
const activeUsers = new Map<number, { id: number; username?: string; first_name: string; last_name?: string; last_seen: Date }>();

// Log all updates to debug
bot.use((ctx, next) => {
  logger.debug('Received update', { 
    type: ctx.updateType,
    userId: ctx.from?.id,
    chatId: ctx.chat?.id,
    content: ctx.message ? ctx.message.text : JSON.stringify(ctx.update) // Log message text if available, otherwise log the whole update
  });

  // Track active users from any message
  if (ctx.from) {
    activeUsers.set(ctx.from.id, {
      id: ctx.from.id,
      username: ctx.from.username,
      first_name: ctx.from.first_name,
      last_name: ctx.from.last_name,
      last_seen: new Date()
    });
  }
  
  return next();
});

// /start command
bot.command('start', (ctx) => {
  ctx.reply('Hello! I am a Telegram bot. What can I do for you?');
});

// /help command
bot.command('help', (ctx) => {
  ctx.reply(`
Available commands:
/start - Start the bot
/help - Show this help
/echo <text> - Repeat the text you send
/count - Count total members in the group (requires bot to be admin)
/admins - List group administrators
/active - List active users tracked by the bot
  `);
});

// /count command - Count members (requires admin)
bot.command('count', async (ctx) => {
  try {
    // Note: getChatMembersCount is deprecated in Telegram Bot API in favor of getChatMemberCount
    // However, Telegraf 4.16.x still uses the old method name. Will update when Telegraf updates.
    const count = await ctx.getChatMembersCount();
    ctx.reply(`Total members in this group: ${count}`);
  } catch (error) {
    logger.error('Failed to count members', { 
      error: error instanceof Error ? error.message : String(error),
      chatId: ctx.chat?.id,
      userId: ctx.from?.id
    });
    
    ctx.reply('Error: I need to be an administrator to count members or this command only works in groups.');
  }
});

// /admins command - List administrators
bot.command('admins', async (ctx) => {
  try {
    const admins = await ctx.getChatAdministrators();
    const adminList = admins.map(admin => {
      const user = admin.user;
      return `- ${user.first_name}${user.last_name ? ' ' + user.last_name : ''}${user.username ? ' (@' + user.username + ')' : ''}`;
    }).join('\n');
    ctx.reply(`Group administrators:\n${adminList}`);
  } catch (error) {
    logger.error('Failed to get administrators', {
      error: error instanceof Error ? error.message : String(error),
      chatId: ctx.chat?.id,
      userId: ctx.from?.id
    });
    ctx.reply('Error: This command only works in groups.');
  }
});

// /active command - List tracked active users
bot.command('active', (ctx) => {
  if (activeUsers.size === 0) {
    ctx.reply('No active users tracked yet. Users will be tracked as they send messages.');
    return;
  }
  
  const userList = Array.from(activeUsers.values())
    .map(user => `- ${user.first_name}${user.last_name ? ' ' + user.last_name : ''}${user.username ? ' (@' + user.username + ')' : ''} (last seen: ${user.last_seen.toLocaleString()})`)
    .join('\n');
  
  ctx.reply(`Active users (${activeUsers.size}):\n${userList}`);
});

// /echo command
bot.command('echo', (ctx) => {
  const text = ctx.message.text.replace('/echo', '').trim();
  if (text) {
    ctx.reply(`Echo: ${text}`);
  } else {
    ctx.reply('Please send text after /echo');
  }
});

// Handler for text messages - only in private chats
bot.on(message('text'), (ctx) => {
  // Only respond in private chats to avoid being invasive in groups
  if (ctx.chat.type === 'private') {
    ctx.reply(`Received: ${ctx.message.text}`);
  }
});

// Start the bot
bot.launch();

// Graceful shutdown
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));

logger.info('Bot started successfully');
