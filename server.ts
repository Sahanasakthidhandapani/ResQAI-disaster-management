import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createExpressApp } from './server/app';
import { getServerConfig } from './server/config/env';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  const cfg = getServerConfig();
  const app = createExpressApp();

  if (!cfg.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(cfg.port, '0.0.0.0', () => {
    console.log(
      `ResQAI server listening on http://0.0.0.0:${cfg.port} (${cfg.nodeEnv})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start ResQAI server:', err);
  process.exit(1);
});
