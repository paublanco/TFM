import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { logger } from "../config/logger";

/**
 * Represents a Model Context Protocol tool with its metadata
 */
export interface MCPTool {
  name: string;
  description: string;
  parameters: unknown;
}

/**
 * Represents a Model Context Protocol provider
 */
export interface IMCPProvider {
  name: string;
  client: Client;
  tools: MCPTool[];
  toolRegistry: Map<string, { client: Client; toolName: string }>;
  close(): Promise<void>;
}

/**
 * Base class for MCP implementations
 */
export abstract class BaseMCPProvider implements IMCPProvider {
  name: string;
  client: Client;
  tools: MCPTool[] = [];
  toolRegistry: Map<string, { client: Client; toolName: string }> = new Map();

  constructor(name: string, client: Client) {
    this.name = name;
    this.client = client;
  }

  /**
   * Process raw MCP tools and add them to the registry. `parameters` is kept as the
   * tool's original JSON Schema - provider-specific adjustments (e.g. Gemini's
   * function-calling schema restrictions, see `normalizeSchemaForGemini`) are applied
   * by the LLMProvider that needs them, not baked in here.
   */
  protected processMCPTools(rawTools: any[]): MCPTool[] {
    return rawTools.map((tool: any) => {
      const parameters = JSON.parse(JSON.stringify(tool.inputSchema));

      const geminiName = `${this.name}__${tool.name}`;
      this.toolRegistry.set(geminiName, { client: this.client, toolName: tool.name });

      return {
        name: geminiName,
        description: tool.description,
        parameters,
      };
    });
  }

  /**
   * Close the MCP connection
   */
  async close(): Promise<void> {
    try {
      await this.client.close();
    } catch (error) {
      // Connection may already be closed
    }
  }
}

/**
 * Normalize a tool's JSON Schema to be compatible with Gemini's function calling,
 * which doesn't support the full JSON Schema spec (no `anyOf`/`oneOf`/`allOf`,
 * `additionalProperties`, `exclusiveMinimum`/`exclusiveMaximum`, or multi-value `type`).
 * Only Gemini needs this - other providers (e.g. Claude) support standard JSON Schema
 * natively and should use `MCPTool.parameters` as-is instead of calling this.
 */
export function normalizeSchemaForGemini(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map((item) => normalizeSchemaForGemini(item));
  }

  if (!schema || typeof schema !== "object") {
    return schema;
  }

  const obj = schema as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    if (
      key === "$schema" ||
      key === "additionalProperties" ||
      key === "anyOf" ||
      key === "oneOf" ||
      key === "allOf" ||
      key === "not" ||
      key === "if" ||
      key === "then" ||
      key === "else" ||
      key === "exclusiveMinimum" ||
      key === "exclusiveMaximum"
    ) {
      continue;
    }

    if (key === "type" && Array.isArray(value)) {
      const firstType = value.find((entry) => typeof entry === "string");
      if (firstType) {
        cleaned[key] = firstType;
      }
      continue;
    }

    cleaned[key] = normalizeSchemaForGemini(value);
  }

  if ("exclusiveMinimum" in obj && typeof obj.exclusiveMinimum === "number") {
    cleaned.minimum = obj.exclusiveMinimum;
  }

  if ("exclusiveMaximum" in obj && typeof obj.exclusiveMaximum === "number") {
    cleaned.maximum = obj.exclusiveMaximum;
  }

  return cleaned;
}

/**
 * Merge the tool registries of multiple MCP providers into a single lookup map,
 * shared by every LLMProvider implementation that needs to dispatch tool calls.
 */
export function mergeToolRegistries(
  mcps: IMCPProvider[]
): Map<string, { client: Client; toolName: string }> {
  const toolRegistry = new Map<string, { client: Client; toolName: string }>();
  for (const mcp of mcps) {
    for (const [toolName, toolRef] of mcp.toolRegistry.entries()) {
      toolRegistry.set(toolName, toolRef);
    }
  }
  return toolRegistry;
}

/**
 * Look up and execute an MCP tool by name, normalizing the result (and any
 * thrown error) into plain text output plus an error flag. Shared by every
 * LLMProvider implementation's tool-calling loop.
 */
export async function executeMCPTool(
  toolRegistry: Map<string, { client: Client; toolName: string }>,
  toolName: string,
  args: unknown
): Promise<{ output: string; isError: boolean }> {
  const target = toolRegistry.get(toolName);
  if (!target) {
    logger.warn(`Unknown tool requested: ${toolName}`);
    return { output: `Unknown tool: ${toolName}`, isError: true };
  }

  try {
    const mcpResult: any = await target.client.callTool({
      name: target.toolName,
      arguments: args as any
    });

    const output = mcpResult.content
      .map((c: any) => (c.type === "text" ? c.text : ""))
      .join("\n");

    return { output, isError: mcpResult.isError === true };
  } catch (error) {
    logger.error(`Tool call failed: ${toolName}`, {
      error: error instanceof Error ? error.message : String(error)
    });
    return {
      output: `Tool call failed: ${error instanceof Error ? error.message : String(error)}`,
      isError: true
    };
  }
}
