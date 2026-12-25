# MALUS 2.0

Personal all-rounder AI agent for Windows, built incrementally on Electron, React, and TypeScript.

## Current Architecture

```text
src/
├── shared/     # Shared IPC channels & typed bridge contracts
├── preload/    # Secure Electron contextBridge (window.malus)
├── main/       # Electron main process & window managers (Dynamic Island + Main App)
└── renderer/   # React UI (#/island and #/main)
```

## Scripts

- `npm run dev` — Run Vite dev server and Electron together
- `npm run typecheck` — Type-check both renderer and Electron TypeScript configs
- `npm run build` — Compile Electron main/preload and Vite renderer bundle
- `npm start` — Build and launch the production Electron app
