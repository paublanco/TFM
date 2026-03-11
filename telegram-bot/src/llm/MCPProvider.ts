import { Client } from "@modelcontextprotocol/sdk/client/index.js";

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
   * Normalize JSON schema to be compatible with Gemini's function calling
   */
  protected normalizeSchema(schema: unknown): unknown {
    if (Array.isArray(schema)) {
      return schema.map((item) => this.normalizeSchema(item));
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

      cleaned[key] = this.normalizeSchema(value);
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
   * Process raw MCP tools and add them to the registry
   */
  protected processMCPTools(rawTools: any[]): MCPTool[] {
    return rawTools.map((tool: any) => {
      const cleanParameters = this.normalizeSchema(
        JSON.parse(JSON.stringify(tool.inputSchema))
      );

      const geminiName = `${this.name}__${tool.name}`;
      this.toolRegistry.set(geminiName, { client: this.client, toolName: tool.name });

      return {
        name: geminiName,
        description: tool.description,
        parameters: cleanParameters,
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
