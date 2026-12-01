import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GraphStore } from '@knit-os/graph-vfs';
import { TaskKernel } from '@knit-os/kernel';
import { openAiProvider } from '@knit-os/kernel/providers';
import { createServer, host, port } from './server.ts';

async function main() {
  const development = process.argv.includes('--development');
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const staticRoot = development ? undefined : resolve(root, 'apps/desktop/dist');
  if (staticRoot && !existsSync(resolve(staticRoot, 'index.html'))) {
    console.error('Run pnpm build before starting the workspace.');
    process.exitCode = 1;
    return;
  }

  const database = resolve(root, process.env.KNITOS_DB_PATH || '.knitos/workspace.sqlite');
  mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
  closeSync(openSync(database, 'a', 0o600));
  const apiKey = process.env.KNITOS_OPENAI_API_KEY?.trim();
  const model = process.env.KNITOS_OPENAI_MODEL?.trim() || 'gpt-5-mini';
  const remote = apiKey ? openAiProvider(apiKey, model) : undefined;
  const graph = new GraphStore(database);
  let kernel: TaskKernel;
  try {
    kernel = new TaskKernel({ path: database, remote });
  } catch (error) {
    graph.close();
    throw error;
  }
  const app = createServer(graph, { development, staticRoot, kernel });
  try {
    const address = await app.listen({ host, port });
    console.log(development ? `KnitOS local API listening at ${address}` : `KnitOS workspace available at ${address}`);
  } catch (error) {
    await app.close();
    if ((error as { code?: string }).code === 'EADDRINUSE') {
      console.error(`The local KnitOS port ${port} is already in use.`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  const close = () => {
    void app.close().catch(() => { process.exitCode = 1; });
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

await main().catch(() => {
  console.error('KnitOS could not start. Check the local database and workspace build.');
  process.exitCode = 1;
});
