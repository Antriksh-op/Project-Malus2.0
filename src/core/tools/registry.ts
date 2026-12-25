import type { MalusTool, OllamaToolSchema, ToolResult } from './types';
import { fileTools } from './builtin/fileTools';
import { memoryTools } from './builtin/memoryTools';
import { shellTools } from './builtin/shellTool';
import { systemTools } from './builtin/systemTools';
import { visionTools } from './builtin/visionTools';
import { webTools } from './builtin/webTools';

const toolMap = new Map<string, MalusTool>();

export function registerTool(tool: MalusTool): void {
  toolMap.set(tool.name, tool);
}

for (const tool of [
  ...systemTools,
  ...fileTools,
  ...shellTools,
  ...memoryTools,
  ...webTools,
  ...visionTools,
]) {
  registerTool(tool);
}

export function getOllamaToolSchemas(options?: {
  includeMemory?: boolean;
}): OllamaToolSchema[] {
  const includeMemory = options?.includeMemory ?? true;
  return Array.from(toolMap.values())
    .filter((tool) => includeMemory || (tool.name !== 'save_memory' && tool.name !== 'forget_memory'))
    .map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>
): Promise<ToolResult> {
  const tool = toolMap.get(name);
  if (!tool) {
    return { ok: false, output: `Unknown tool: ${name}` };
  }
  try {
    return await tool.execute(args);
  } catch (err) {
    return {
      ok: false,
      output: err instanceof Error ? err.message : String(err),
    };
  }
}
