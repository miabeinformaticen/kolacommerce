import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { apiRateLimiter, securityHeaders } from './src/middleware/security.ts';
import { orgRouter } from './src/routes/org.ts';
import { catalogRouter } from './src/routes/catalog.ts';
import { inventoryRouter } from './src/routes/inventory.ts';
import { purchasingCustomersRouter } from './src/routes/purchasing-customers.ts';
import { posFinanceRouter } from './src/routes/pos-finance.ts';
import { documentsRouter } from './src/routes/documents.ts';
import { intelligenceRouter } from './src/routes/intelligence.ts';
import { saasComplianceRouter } from './src/routes/saas-compliance.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  // Trust only an explicitly configured proxy hop count. Unrestricted trust
  // lets clients spoof X-Forwarded-For and evade IP-based rate limits.
  const trustedProxyHops = Number(process.env['TRUST_PROXY_HOPS'] ?? 0);
  app.set('trust proxy', Number.isInteger(trustedProxyHops) && trustedProxyHops >= 0 ? trustedProxyHops : 0);
  app.use(securityHeaders);
  app.use(express.json({ limit: '2mb' }));

  const healthHandler = (_req: express.Request, res: express.Response) => {
    res.json({
      ok: true,
      service: 'kolacommerce-api',
      version: 'v1',
      timestamp: new Date().toISOString(),
    });
  };

  app.get('/api/health', healthHandler);
  app.get('/api/v1/health', healthHandler);

  const routers = [
    orgRouter,
    catalogRouter,
    inventoryRouter,
    purchasingCustomersRouter,
    posFinanceRouter,
    documentsRouter,
    intelligenceRouter,
    saasComplianceRouter,
  ];

  // Mount versioned /api/v1 and backward-compatible /api routes behind rate limiter
  app.use('/api/v1', apiRateLimiter, ...routers);
  app.use('/api', apiRateLimiter, ...routers);

  return app;
}

async function startServer() {
  const app = createApp();
  const portArgIdx = process.argv.indexOf('--port');
  const cliPort = portArgIdx >= 0 ? Number(process.argv[portArgIdx + 1]) : NaN;
  const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env['PORT'] ?? 3000);

  if (process.env['NODE_ENV'] !== 'production') {
    const vitePromise = createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KolaCommerce server listening on http://0.0.0.0:${PORT}`);
  });
}

if (process.env['NODE_ENV'] !== 'test') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
