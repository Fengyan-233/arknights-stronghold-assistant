#!/usr/bin/env node
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Workspace packages `@weishu/core-engine` and `@weishu/shared-types` export
 * `./src/index.ts` for Vite/Vitest dev ergonomics. When executing compiled JS
 * directly via Node 24 (`node ./dist/cli.js`), register a lightweight Node 24
 * module hook that redirects those workspace packages to their built `dist/index.js`.
 */
function registerWorkspaceDistHooks(): void {
  const registerHooks = (
    nodeModule as unknown as {
      registerHooks?: (hooks: {
        resolve?: (
          specifier: string,
          context: Record<string, unknown>,
          nextResolve: (specifier: string, context: Record<string, unknown>) => unknown,
        ) => unknown;
      }) => void;
    }
  ).registerHooks;

  if (typeof registerHooks !== 'function') {
    return;
  }

  const cliDir = path.dirname(fileURLToPath(import.meta.url));
  const packagesDir = path.resolve(cliDir, '..', '..');
  const distMap = new Map<string, string>([
    ['@weishu/core-engine', path.join(packagesDir, 'core-engine', 'dist', 'index.js')],
    ['@weishu/shared-types', path.join(packagesDir, 'shared-types', 'dist', 'index.js')],
  ]);

  registerHooks({
    resolve(specifier, context, nextResolve) {
      const target = distMap.get(specifier);
      if (target && fs.existsSync(target)) {
        return {
          url: pathToFileURL(target).href,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
}

registerWorkspaceDistHooks();

const { runCli } = await import('./cliMain.js');
const exitCode = await runCli(process.argv.slice(2));
if (exitCode !== 0) {
  process.exitCode = exitCode;
}
