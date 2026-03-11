import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { BaseMCPProvider } from "./MCPProvider";
import { logger } from "../config/logger";

/**
 * Trello MCP Provider
 * Initializes and manages the Trello Model Context Protocol
 */
export class TrelloMCPProvider extends BaseMCPProvider {
  constructor(client: Client) {
    super("trello", client);
  }

  /**
   * Initialize Trello MCP from environment variables
   */
  static async initialize(): Promise<TrelloMCPProvider | null> {
    try {
      const TRELLO_API_KEY = process.env.TRELLO_API_KEY || "";
      const TRELLO_TOKEN = process.env.TRELLO_TOKEN || "";
      const TRELLO_BOARD_ID = process.env.TRELLO_BOARD_ID || "";

      if (!TRELLO_API_KEY || !TRELLO_TOKEN) {
        logger.debug("Trello MCP not configured (missing credentials)");
        return null;
      }

      const trelloExtraArgs = (process.env.MCP_TRELLO_ARGS || "").trim();
      const trelloDefaultArgs = [
        "--registry",
        "https://registry.npmjs.org",
        "-y",
        "@delorenj/mcp-server-trello",
      ];

      const trelloTransport = new StdioClientTransport({
        command: "npx",
        args: trelloExtraArgs ? trelloExtraArgs.split(" ") : trelloDefaultArgs,
        env: {
          TRELLO_API_KEY,
          TRELLO_TOKEN,
          ...(TRELLO_BOARD_ID ? { TRELLO_BOARD_ID } : {}),
        },
      });

      const trelloClient = new Client(
        { name: "Gemini-Trello", version: "1.0.0" },
        { capabilities: {} }
      );

      await trelloClient.connect(trelloTransport);
      logger.info("Trello MCP client connected successfully");

      const trelloToolsList = await trelloClient.listTools();
      logger.debug(`Trello tools loaded: ${trelloToolsList.tools.length} tools available`);

      const provider = new TrelloMCPProvider(trelloClient);
      provider.tools = provider.processMCPTools(trelloToolsList.tools);

      logger.info(`Trello MCP initialized with ${provider.tools.length} tools`);
      return provider;
    } catch (error) {
      logger.warn("Trello MCP initialization failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }
}
