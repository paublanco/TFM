import { llmProviderRegistry } from '../llm/ProviderRegistry';

/**
 * One-time application configuration, run once before any bot/project is
 * started. Add here any startup-only setup (LLM provider exceptions, etc.).
 */
export function configureApp(): void {
  // Excepcions de proveïdor LLM per agent (per defecte: LLM_PROVIDER per tots)
  llmProviderRegistry.setException('intention', 'gemini');
}
