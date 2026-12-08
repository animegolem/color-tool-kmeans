// Serves the playground on this machine only. TypeScript is served with its types stripped, so there is no build step.
// node app/playground/serve.mjs [--film path/to/film.mp4] [--port 8750]
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const option = (name, fallback) =>
  process.argv.includes(name)
    ? process.argv[process.argv.indexOf(name) + 1]
    : fallback;
const film = option('--film', '');
const port = Number(option('--port', 8750));
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
};
const PUBLIC = ['app/', 'color-core-wasm/pkg-web/'];

const server = createServer((req, res) => {
  const name =
    decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1) ||
    'app/playground/index.html';
  if (name === 'film') return sendFilm(req, res);
  const file = path.join(root, path.normalize(name));
  const type = TYPES[path.extname(file)];
  if (
    !PUBLIC.some((p) => path.relative(root, file).startsWith(p)) ||
    !type ||
    !existsSync(file)
  )
    return res.writeHead(404).end();
  const body =
    file.endsWith('.ts') && !file.endsWith('.d.ts')
      ? stripTypeScriptTypes(readFileSync(file, 'utf8'))
      : readFileSync(file);
  res
    .writeHead(200, {
      'content-type': `${type}; charset=utf-8`.replace(
        'wasm; charset=utf-8',
        'wasm'
      ),
      'cache-control': 'no-store',
    })
    .end(body);
});

// Seeking needs byte ranges.
function sendFilm(req, res) {
  if (!film || !existsSync(film)) return res.writeHead(404).end();
  const { size, mtime } = statSync(film);
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
  const from = range ? Number(range[1]) : 0;
  const to = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (from > to)
    return res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
  const head = {
    'content-type': film.endsWith('.webm') ? 'video/webm' : 'video/mp4',
    'accept-ranges': 'bytes',
    'last-modified': mtime.toUTCString(),
    'content-length': to - from + 1,
  };
  if (range) head['content-range'] = `bytes ${from}-${to}/${size}`;
  res.writeHead(range ? 206 : 200, head);
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(film, { start: from, end: to });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
server.listen(port, '127.0.0.1', () =>
  console.log(`playground: http://localhost:${port}/`)
);
