/// <reference types="vite/client" />
import type { MalusBridge } from '../shared/ipc';

declare global {
  interface Window {
    malus: MalusBridge;
  }
}

export {};
