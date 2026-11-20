import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// Starts the extension dev build and the backend Worker together; Ctrl+C stops both.

/** Installs the server's dependencies on first run. */
function ensureServerDeps() {
  if (existsSync('server/node_modules')) return;
  console.log('[dev-all] Installing server dependencies...');
  const install = spawnSync('npm', ['install'], { cwd: 'server', stdio: 'inherit', shell: true });
  if (install.status !== 0) process.exit(install.status ?? 1);
}

/** Starts one `npm run dev` process in the given folder and returns it. */
function start(cwd) {
  return spawn('npm', ['run', 'dev'], { cwd, stdio: 'inherit', shell: true });
}

ensureServerDeps();
if (!existsSync('server/.dev.vars')) {
  console.warn('[dev-all] server/.dev.vars is missing. Add DETECTOR_URL=http://127.0.0.1:8000 (and start the classifier) or ANTHROPIC_API_KEY=..., or checks will fail.');
}

const children = [start('server'), start('.')];

/** Stops both processes and exits. */
function shutdown(code = 0) {
  for (const child of children) child.kill();
  process.exit(code);
}

for (const child of children) child.on('exit', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
