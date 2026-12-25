import type { MalusTool } from '../types';

export const visionTools: MalusTool[] = [
  {
    name: 'capture_screen',
    description:
      "Capture a screenshot of the user's current screen to see what they are looking at and answer questions about it.",
    parameters: {
      type: 'object',
      properties: {},
    },
    async execute() {
      return {
        ok: true,
        output: 'SCREEN_CAPTURE_REQUESTED',
      };
    },
  },
];
