import type { Request, Response } from 'express';
import { createApiApp } from '../server/app.js';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApiApp();
  }
  return cachedApp;
}

export default function handler(req: Request, res: Response) {
  try {
    const app = getApp();
    return app(req, res);
  } catch (err) {
    console.error('[EVOLYS Vercel Handler Error]', err);
    if (!res.headersSent) {
      const message =
        err instanceof Error
          ? err.message
          : 'Erreur interne lors de l’initialisation du serveur EVOLYS.';
      res.status(500).json({ error: message });
    }
  }
}
