export interface ToolParameterProperty {
  type: 'string' | 'number' | 'boolean';
  description: string;
}

export interface ToolParametersSchema {
  type: 'object';
  properties: Record<string, ToolParameterProperty>;
  required?: string[];
}

export interface ToolResult {
  ok: boolean;
  output: string;
}

export interface MalusTool {
  name: string;
  description: string;
  parameters: ToolParametersSchema;
  execute(args: Record<string, unknown>): Promise<ToolResult>;
}

export interface OllamaToolSchema {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: ToolParametersSchema;
  };
}
