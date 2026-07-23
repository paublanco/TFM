import { z } from 'zod';
import * as dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1, 'TELEGRAM_BOT_TOKEN is required'),
  TELEGRAM_HANDLER_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(300),
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_API_BASE_URL: z.string().url().default('https://api.github.com'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.enum(['gemini-3.1-pro-preview', 'gemini-2.5-flash']).default('gemini-2.5-flash'),
  CLAUDE_API_KEY: z.string().optional(),
  CLAUDE_MODEL: z.enum(['claude-sonnet-5', 'claude-opus-4-8', 'claude-haiku-4-5']).default('claude-sonnet-5'),
  LLM_PROVIDER: z.enum(['gemini', 'claude']).default('gemini'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATA_DIR: z.string().default('./data')
});

export type Environment = z.infer<typeof envSchema>;

export const env = envSchema.parse(process.env);
