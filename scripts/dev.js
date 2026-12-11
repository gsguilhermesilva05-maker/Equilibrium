import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { open, readFile, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const envPath = resolve(root, '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

const preferredPort = Number(process.env.EQUILIBRIUM_PORT || 5173);
const portCount = Math.min(50, Math.max(1, Number(process.env.EQUILIBRIUM_PORT_COUNT || 20)));
const healthPath = '/__equilibrium_health';
const projectId = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16);
const viteCli = resolve(root, 'node_modules/vite/bin/vite.js');
const lockPath = resolve(tmpdir(), `equilibrium-${projectId}.lock`);
const readyTimeoutMs = 20_000;
let vite;
let apiServer;
let lockHandle;
let stopping = false;
let exitCode = 0;

function urlFor(port) {
  return `http://localhost:${port}/`;
}

async function getProjectServer(port) {
  try {
    const response = await fetch(`http://localhost:${port}${healthPath}`, { signal: AbortSignal.timeout(500) });
    if (!response.ok) return false;
    const body = await response.json();
    return body.app === 'equilibrium-financas' && body.projectId === projectId;
  } catch {
    return false;
  }
}

async function findProjectServer() {
  for (let port = preferredPort; port < preferredPort + portCount; port += 1) {
    if (await getProjectServer(port)) return port;
  }
  return undefined;
}

async function portIsFree(port) {
  const canListen = (host) => new Promise((resolveFree) => {
    const probe = createServer();
    probe.once('error', (error) => resolveFree(['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'ENOTSUP'].includes(error.code)));
    probe.listen(port, host, () => probe.close(() => resolveFree(true)));
  });
  const [ipv4Available, ipv6Available] = await Promise.all([canListen('127.0.0.1'), canListen('::1')]);
  return ipv4Available && ipv6Available;
}

function portOwner(port) {
  if (process.platform !== 'win32') return 'processo não identificado';
  try {
    const output = execFileSync('netstat.exe', ['-ano', '-p', 'tcp'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const entry = output.split(/\r?\n/).find((line) => {
      const columns = line.trim().split(/\s+/);
      return columns[0] === 'TCP' && columns[1]?.endsWith(`:${port}`) && columns[3] === 'LISTENING';
    });
    const pid = entry?.trim().split(/\s+/).at(-1);
    if (!pid) return 'processo não identificado';
    try {
      const processName = execFileSync('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      return `PID ${pid}${processName ? ` (${processName.split(',')[0].replaceAll('"', '')})` : ''}`;
    } catch {
      return `PID ${pid} (nome do processo indisponível nesta sessão)`;
    }
  } catch {
    return 'processo não identificado';
  }
}

async function acquireStartupLock() {
  const deadline = Date.now() + readyTimeoutMs;
  while (Date.now() < deadline) {
    const existingPort = await findProjectServer();
    if (existingPort !== undefined) return { existingPort };

    try {
      lockHandle = await open(lockPath, 'wx');
      await lockHandle.writeFile(JSON.stringify({ pid: process.pid, root }));
      return { acquired: true };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }

    let ownerAlive = true;
    try {
      const lock = JSON.parse(await readFile(lockPath, 'utf8'));
      process.kill(lock.pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH' || error instanceof SyntaxError || error.code === 'ENOENT') ownerAlive = false;
    }
    if (!ownerAlive) {
      try { await unlink(lockPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      continue;
    }
    await delay(250);
  }
  throw new Error('Outra inicialização deste projeto continua em andamento, mas não respondeu dentro do prazo. Aguarde alguns segundos e tente novamente.');
}

function abrirNavegador(url) {
  if (process.env.EQUILIBRIUM_OPEN_BROWSER === '0') return;
  if (process.platform === 'win32') {
    const navegador = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true });
    navegador.once('error', (error) => console.error(`Não foi possível abrir o navegador automaticamente: ${error.message}`));
    navegador.unref();
    return;
  }
  const comando = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const navegador = spawn(comando, [url], { detached: true, stdio: 'ignore' });
  navegador.once('error', (error) => console.error(`Não foi possível abrir o navegador automaticamente: ${error.message}`));
  navegador.unref();
}

function parar(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  if (vite && vite.exitCode === null) vite.kill(signal);
  if (apiServer && apiServer.exitCode === null) apiServer.kill(signal);
}

process.once('SIGINT', () => parar('SIGINT'));
process.once('SIGTERM', () => parar('SIGTERM'));

async function iniciarVite(port) {
  vite = spawn(process.execPath, [viteCli, '--host', 'localhost', '--port', String(port), '--strictPort'], {
    cwd: root,
    env: process.env,
    stdio: ['inherit', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  vite.stdout.on('data', (chunk) => process.stdout.write(chunk));
  vite.stderr.on('data', (chunk) => {
    const texto = chunk.toString();
    stderr = `${stderr}${texto}`.slice(-8000);
    process.stderr.write(chunk);
  });

  let ended;
  const exit = new Promise((resolveExit) => vite.once('exit', (code, signal) => {
    ended = { code, signal };
    resolveExit(ended);
  }));
  vite.once('error', (error) => { ended = { error }; });

  const deadline = Date.now() + readyTimeoutMs;
  while (!stopping && Date.now() < deadline) {
    if (await getProjectServer(port)) return { ready: true, exit };
    if (ended) {
      const occupied = /already in use|EADDRINUSE/i.test(stderr);
      return { ready: false, occupied, ended, stderr, exit };
    }
    await delay(200);
  }
  return { ready: false, timedOut: !stopping, stderr, exit };
}

async function iniciarApiSeNecessario() {
  try {
    const response = await fetch('http://127.0.0.1:3001/api/health', { signal: AbortSignal.timeout(500) });
    if ((await response.json()).app === 'equilibrium-financas') return false;
  } catch {}
  apiServer = spawn(process.execPath, [resolve(root, 'server/index.js')], {
    cwd: root,
    env: { ...process.env, HOST: '127.0.0.1' },
    stdio: ['ignore', 'inherit', 'inherit'],
    windowsHide: true,
  });
  const deadline = Date.now() + readyTimeoutMs;
  while (!stopping && Date.now() < deadline) {
    try {
      const response = await fetch('http://127.0.0.1:3001/api/health', { signal: AbortSignal.timeout(500) });
      if ((await response.json()).app === 'equilibrium-financas') return true;
    } catch {}
    if (apiServer.exitCode !== null) throw new Error(`O backend encerrou com código ${apiServer.exitCode}.`);
    await delay(200);
  }
  throw new Error('O backend não respondeu na porta 3001.');
}

async function run() {
  console.log('Equilibrium: verificando inicialização local...');
  if (!existsSync(viteCli)) {
    throw new Error('As dependências do projeto não estão instaladas. Execute npm.cmd install no diretório do Equilibrium e tente novamente.');
  }

  const apiStarted = await iniciarApiSeNecessario();
  const initialPort = await findProjectServer();
  if (initialPort !== undefined) {
    console.log(`Equilibrium pronto em ${urlFor(initialPort)} (servidor deste projeto já ativo).`);
    if (apiStarted) await new Promise((resolve) => apiServer.once('exit', resolve));
    return;
  }

  const lock = await acquireStartupLock();
  if (lock.existingPort !== undefined) {
    console.log(`Equilibrium pronto em ${urlFor(lock.existingPort)} (servidor deste projeto já ativo).`);
    if (apiStarted) await new Promise((resolve) => apiServer.once('exit', resolve));
    return;
  }

  const conflicts = [];
  for (let port = preferredPort; port < preferredPort + portCount; port += 1) {
    const runningPort = await findProjectServer();
    if (runningPort !== undefined) {
      console.log(`Equilibrium pronto em ${urlFor(runningPort)} (servidor deste projeto reutilizado).`);
      if (apiStarted) await new Promise((resolve) => apiServer.once('exit', resolve));
      return;
    }

    if (!(await portIsFree(port))) {
      const owner = portOwner(port);
      conflicts.push(`${port} (${owner})`);
      console.warn(`Equilibrium: porta ${port} ocupada por ${owner}; nenhum processo será encerrado.`);
      continue;
    }

    console.log(`Equilibrium: iniciando Vite na porta ${port}...`);
    const result = await iniciarVite(port);
    if (stopping) return;
    if (result.ready) {
      const url = urlFor(port);
      console.log(`Equilibrium pronto em ${url}`);
      abrirNavegador(url);
      await result.exit;
      return;
    }
    if (result.occupied) {
      const newlyRunningPort = await findProjectServer();
      if (newlyRunningPort !== undefined) {
        console.log(`Equilibrium pronto em ${urlFor(newlyRunningPort)} (servidor deste projeto reutilizado).`);
        return;
      }
      conflicts.push(`${port} (ocupada durante a inicialização)`);
      continue;
    }
    if (result.ended?.error) throw result.ended.error;
    if (result.ended) throw new Error(`O Vite encerrou com código ${result.ended.code ?? result.ended.signal}.${result.stderr ? ` Saída original: ${result.stderr.trim()}` : ''}`);
    if (result.timedOut) throw new Error(`O Vite não respondeu em ${readyTimeoutMs / 1000} segundos. Confira a saída original acima, a instalação do Vite e as portas locais.`);
  }

  throw new Error(`Nenhuma porta local entre ${preferredPort} e ${preferredPort + portCount - 1} está disponível. Conflitos: ${conflicts.join('; ') || 'não foi possível reservar as portas'}. Feche apenas o programa que você reconhece ou altere EQUILIBRIUM_PORT; nenhum processo foi encerrado.`);
}

try {
  await run();
} catch (error) {
  console.error(`Equilibrium: falha na inicialização: ${error.message}`);
  exitCode = 1;
  parar();
} finally {
  if (apiServer && apiServer.exitCode === null) apiServer.kill('SIGTERM');
  if (lockHandle) {
    await lockHandle.close();
    try {
      const lock = JSON.parse(await readFile(lockPath, 'utf8'));
      if (lock.pid === process.pid && lock.root === root) await unlink(lockPath);
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) console.error(`Não foi possível remover o bloqueio temporário de inicialização: ${error.message}`);
    }
  }
}

process.exitCode = exitCode;
