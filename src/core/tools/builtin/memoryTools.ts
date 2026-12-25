import {
  addMemory,
  deleteMemory,
  listMemories,
} from '../../storage/memoryStore';
import type { MalusTool } from '../types';

export const memoryTools: MalusTool[] = [
  {
    name: 'save_memory',
    description:
      'Save a durable fact or preference about the user (name, job/studies, hobbies, likes/dislikes, goals, PC setup) so Malus remembers it across all future chats.',
    parameters: {
      type: 'object',
      properties: {
        fact: {
          type: 'string',
          description:
            'A concise, clear third-person or direct fact about the user (e.g. "User is studying electrical engineering", "User prefers dark themes").',
        },
      },
      required: ['fact'],
    },
    async execute(args) {
      const fact = String(args.fact ?? '').trim();
      if (!fact) {
        return { ok: false, output: 'Missing fact to save.' };
      }
      addMemory(fact);
      return { ok: true, output: `Saved to memory: ${fact}` };
    },
  },
  {
    name: 'forget_memory',
    description:
      'Remove a saved user memory that matches the given keyword or phrase.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keyword or phrase of the memory to remove',
        },
      },
      required: ['query'],
    },
    async execute(args) {
      const query = String(args.query ?? '').trim().toLowerCase();
      if (!query) {
        return { ok: false, output: 'Missing memory query.' };
      }
      const matches = listMemories().filter((m) =>
        m.content.toLowerCase().includes(query)
      );
      if (matches.length === 0) {
        return { ok: false, output: `No memory matched "${query}".` };
      }
      for (const item of matches) {
        deleteMemory(item.id);
      }
      return {
        ok: true,
        output: `Removed ${matches.length} matching memory item(s).`,
      };
    },
  },
];
