// Code leg of the Color Tool state-machine gate. Drives the repo's real modules.
// COLOR_TOOL_ROOT selects the checkout (default: the one this file is in).
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(
  process.env.COLOR_TOOL_ROOT ?? path.join(here, '..', '..')
);
const app = path.join(root, 'tauri-app');
const require = createRequire(path.join(app, 'package.json'));
const compilerUrl = pathToFileURL(require.resolve('svelte/compiler')).href;
const compilerModule = await import(compilerUrl);
const compiler = compilerModule.default ?? compilerModule;
const esbuild = await import(pathToFileURL(require.resolve('esbuild')).href);
const transformTs = esbuild.transform ?? esbuild.default.transform;

function realRunes() {
  return {
    name: 'gate-real-runes',
    enforce: 'pre',
    async transform(source, id) {
      const filename = id.split('?', 1)[0];
      if (filename.endsWith('.svelte')) {
        const out = compiler.compile(source, {
          filename,
          generate: 'client',
          dev: false,
          css: 'injected',
        });
        return { code: out.js.code, map: out.js.map };
      }
      if (filename.endsWith('.svelte.ts') || filename.endsWith('.svelte.js')) {
        const js = filename.endsWith('.ts')
          ? (
              await transformTs(source, {
                loader: 'ts',
                target: 'esnext',
                sourcefile: filename,
              })
            ).code
          : source;
        const out = compiler.compileModule(js, {
          filename,
          generate: 'client',
          dev: false,
        });
        return { code: out.js.code, map: out.js.map };
      }
      return null;
    },
  };
}

export default {
  root: app,
  plugins: [realRunes()],
  server: { fs: { strict: false } },
  resolve: {
    conditions: ['browser'],
    alias: [
      { find: /^@app\//, replacement: path.join(app, 'src') + '/' },
      { find: /^@gate\//, replacement: here + '/' },
      {
        find: /^happy-dom$/,
        replacement: path.join(
          here,
          '.deps/node_modules/happy-dom/lib/index.js'
        ),
      },
    ],
  },
  test: {
    environment: 'node',
    dir: here,
    include: ['**/*.spec.ts'],
    exclude: ['node_modules/**', '.deps/**'],
    setupFiles: [
      path.join(here, 'setup-dom.ts'),
      path.join(here, 'setup-mocks.ts'),
    ],
    server: { deps: { inline: [/svelte/, /@tauri-apps/] } },
    testTimeout: 30000,
  },
};
