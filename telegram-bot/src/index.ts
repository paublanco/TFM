import { env } from './config/environment';
import { logger } from './config/logger';
import { configureApp } from './config/startup';
import { ChatBot } from './bot/ChatBot';
import { Project } from './project/Project';

// Create and start bots
const bots: ChatBot[] = [];

async function startBots() {
  // Create the main bot
  const mainBot = new ChatBot(env.TELEGRAM_BOT_TOKEN);
  bots.push(mainBot);
  
  // Launch all bots
  for (const bot of bots) {
    await bot.launch();
  }
  
  logger.info('All bots started successfully', { count: bots.length });
}

// Graceful shutdown
async function stopBots(signal: string) {
  logger.info('Stopping bots...', { signal });
  
  // First, cleanup all projects to ensure data is saved
  await Project.cleanup();
  
  // Then stop all bots
  for (const bot of bots) {
    bot.stop(signal);
  }
  
  logger.info('All bots stopped', { signal });
}

process.once('SIGINT', () => {
  stopBots('SIGINT')
    .then(() => process.exit(0))
    .catch((error) => {
      logger.error('Error during shutdown', { 
        error: error instanceof Error ? error.message : String(error) 
      });
      process.exit(1);
    });
});

process.once('SIGTERM', () => {
  stopBots('SIGTERM')
    .then(() => process.exit(0))
    .catch((error) => {
      logger.error('Error during shutdown', { 
        error: error instanceof Error ? error.message : String(error) 
      });
      process.exit(1);
    });
});

// One-time startup configuration (must run before any Project is constructed)
configureApp();

// Start the application
startBots().catch(error => {
  logger.error('Failed to start bots', { 
    error: error instanceof Error ? error.message : String(error) 
  });
  process.exit(1);
});
