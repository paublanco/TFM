import { Telegraf } from 'telegraf';
import { message } from 'telegraf/filters';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const token = process.env.TELEGRAM_BOT_TOKEN;

if (!token) {
  throw new Error('TELEGRAM_BOT_TOKEN is not defined in .env');
}

const bot = new Telegraf(token);

// Store active users (in memory - use a database in production)
const activeUsers = new Map<number, { id: number; username?: string; first_name: string; last_name?: string; last_seen: Date }>();

// Log all updates to debug
bot.use((ctx, next) => {
  console.log("*************************************")
  console.log('Received update:', JSON.stringify(ctx.update, null, 2));
  console.log("#####################################")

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
    const count = await ctx.getChatMembersCount();
    ctx.reply(`Total members in this group: ${count}`);
  } catch (error) {
    ctx.reply('Error: I need to be an administrator to count members.');
    console.error(error);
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
    ctx.reply('Error: This command only works in groups.');
    console.error(error);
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

// Handler for text messages
bot.on(message('text'), (ctx) => {
  ctx.reply(`Received: ${ctx.message.text}`);
});

// Start the bot
bot.launch();

// Graceful shutdown
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));

console.log('Bot started successfully');
