import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import {
  MICROSOFT_CALLBACK_PATH,
  MICROSOFT_SCOPES,
  MS_SESSION_COOKIE_NAME,
  MS_STATE_COOKIE_NAME,
  consumeMicrosoftOAuthState,
  createMicrosoftOAuthState,
  deleteOutlookSession,
  getMicrosoftOAuthConfig,
  getOutlookSession,
  isAllowedOAuthOrigin,
  parseCookieHeader,
  renderOAuthCallbackHtml,
  sanitizeEmailAddress,
  sanitizeHeaderLine,
  saveOutlookSession,
  type OutlookSessionEntry,
} from './helpers.js';

const BASE_SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: MICROSOFT_CALLBACK_PATH,
};

function readCookie(req: Request, name: string): string | undefined {
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[name];
}

async function fetchMicrosoftProfile(accessToken: string): Promise<{
  email?: string;
  displayName?: string;
}> {
  const res = await fetch('https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) return {};
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const mail = typeof data.mail === 'string' && data.mail ? data.mail : undefined;
  const upn =
    typeof data.userPrincipalName === 'string' && data.userPrincipalName
      ? data.userPrincipalName
      : undefined;
  const displayName =
    typeof data.displayName === 'string' && data.displayName
      ? data.displayName.slice(0, 120)
      : undefined;
  return { email: mail || upn, displayName };
}

async function ensureFreshOutlookToken(
  sessionId: string,
  session: OutlookSessionEntry
): Promise<string | null> {
  if (session.accessToken && session.expiresAtMs > Date.now() + 60_000) {
    return session.accessToken;
  }
  if (!session.refreshToken) {
    deleteOutlookSession(sessionId);
    return null;
  }
  const cfg = getMicrosoftOAuthConfig();
  if (!cfg.configured) return null;

  try {
    const tokenRes = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
        scope: MICROSOFT_SCOPES,
      }),
    });
    const tokenData = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!tokenRes.ok || !tokenData.access_token) {
      deleteOutlookSession(sessionId);
      return null;
    }
    const expiresInSec = Number(tokenData.expires_in) || 3600;
    saveOutlookSession(sessionId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || session.refreshToken,
      expiresAtMs: Date.now() + expiresInSec * 1000,
      email: session.email,
      displayName: session.displayName,
    });
    return tokenData.access_token;
  } catch {
    return null;
  }
}

/**
 * Module M6 — Microsoft Outlook / Graph OAuth 2.0 router.
 * Mount at Express root so BOTH /api/oauth/microsoft/* AND /auth/microsoft/callback(/) resolve.
 */
export function createOutlookOAuthRouter() {
  const router = express.Router();

  // 1. Public connection status (never leaks tokens or secrets)
  router.get('/api/oauth/microsoft/status', (req: Request, res: Response) => {
    const cfg = getMicrosoftOAuthConfig();
    const sessionId = readCookie(req, MS_SESSION_COOKIE_NAME);
    const session = getOutlookSession(sessionId);
    res.json({
      configured: cfg.configured,
      connected: Boolean(session),
      email: session?.email || null,
      displayName: session?.displayName || null,
      redirectUri: cfg.redirectUri,
    });
  });

  // 2. Build Microsoft authorization URL with PKCE + browser-bound CSRF state cookie
  router.get('/api/oauth/microsoft/url', (_req: Request, res: Response) => {
    const cfg = getMicrosoftOAuthConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error:
          'Outlook n’est pas encore configuré sur le serveur (MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET).',
        code: 'MICROSOFT_NOT_CONFIGURED',
        redirectUri: cfg.redirectUri,
      });
      return;
    }

    const { state, nonce, codeChallenge } = createMicrosoftOAuthState();
    res.cookie(MS_STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      response_type: 'code',
      redirect_uri: cfg.redirectUri,
      response_mode: 'query',
      scope: MICROSOFT_SCOPES,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    res.json({ url: `${cfg.authorizeUrl}?${params.toString()}` });
  });

  // 3. OAuth callback handler (with & without trailing slash; never emits 502/503/504)
  router.get(
    [MICROSOFT_CALLBACK_PATH, `${MICROSOFT_CALLBACK_PATH}/`],
    async (req: Request, res: Response) => {
      const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
      const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
      const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
      const stateNonce = readCookie(req, MS_STATE_COOKIE_NAME);

      res.clearCookie(MS_STATE_COOKIE_NAME, STATE_COOKIE_BASE_OPTIONS);

      const stateResult = consumeMicrosoftOAuthState(state, stateNonce);
      if (error || !code || !stateResult.valid || !stateResult.codeVerifier) {
        res
          .status(400)
          .type('html')
          .send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
        return;
      }

      const cfg = getMicrosoftOAuthConfig();
      if (!cfg.configured) {
        res
          .status(500)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Microsoft OAuth not configured'));
        return;
      }

      try {
        const tokenResp = await fetch(cfg.tokenUrl, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            client_id: cfg.clientId,
            client_secret: cfg.clientSecret,
            grant_type: 'authorization_code',
            code,
            redirect_uri: cfg.redirectUri,
            code_verifier: stateResult.codeVerifier,
            scope: MICROSOFT_SCOPES,
          }),
        });

        const tokenData = (await tokenResp.json().catch(() => ({}))) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          error_description?: string;
          error?: string;
        };

        if (!tokenResp.ok || !tokenData.access_token) {
          throw new Error(tokenData.error || 'Token exchange failed');
        }

        const profile = await fetchMicrosoftProfile(tokenData.access_token);
        const sessionId = crypto.randomBytes(32).toString('hex');
        const expiresInSec = Number(tokenData.expires_in) || 3600;

        saveOutlookSession(sessionId, {
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token,
          expiresAtMs: Date.now() + expiresInSec * 1000,
          email: profile.email,
          displayName: profile.displayName,
        });

        res.cookie(MS_SESSION_COOKIE_NAME, sessionId, {
          ...BASE_SESSION_COOKIE_OPTIONS,
          maxAge: 7 * 24 * 60 * 60 * 1000,
        });
        res.type('html').send(renderOAuthCallbackHtml(true));
      } catch {
        // Avoid 502/503/504 (intercepted by AI Studio Nginx warmup.html)
        res
          .status(500)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Token exchange failed'));
      }
    }
  );

  // 4. Disconnect Outlook (strict Origin CSRF validation)
  router.post('/api/oauth/microsoft/disconnect', (req: Request, res: Response) => {
    if (!isAllowedOAuthOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Origine de requête non autorisée.' });
      return;
    }
    const sessionId = readCookie(req, MS_SESSION_COOKIE_NAME);
    deleteOutlookSession(sessionId);
    res.clearCookie(MS_SESSION_COOKIE_NAME, BASE_SESSION_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  // 5. Create Draft in Outlook via Microsoft Graph (strict Origin check)
  router.post('/api/oauth/microsoft/draft', async (req: Request, res: Response) => {
    if (!isAllowedOAuthOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Origine de requête non autorisée.' });
      return;
    }
    const sessionId = readCookie(req, MS_SESSION_COOKIE_NAME);
    const session = getOutlookSession(sessionId);
    if (!sessionId || !session) {
      res.status(401).json({ error: 'Compte Outlook non connecté.' });
      return;
    }

    const accessToken = await ensureFreshOutlookToken(sessionId, session);
    if (!accessToken) {
      res.clearCookie(MS_SESSION_COOKIE_NAME, BASE_SESSION_COOKIE_OPTIONS);
      res.status(401).json({ error: 'Session Outlook expirée. Veuillez vous reconnecter.' });
      return;
    }

    const subject = sanitizeHeaderLine(req.body?.subject, 240);
    const bodyText = typeof req.body?.body === 'string' ? req.body.body.slice(0, 20000) : '';
    const toRaw = req.body?.to;
    const toEmail = toRaw ? sanitizeEmailAddress(toRaw) : null;
    if (toRaw && !toEmail) {
      res.status(400).json({ error: 'Adresse e-mail du destinataire invalide.' });
      return;
    }
    if (!subject) {
      res.status(400).json({ error: 'L’objet du brouillon est requis.' });
      return;
    }

    try {
      const messagePayload: Record<string, unknown> = {
        subject,
        body: { contentType: 'Text', content: bodyText },
        isDraft: true,
      };
      if (toEmail) {
        messagePayload.toRecipients = [{ emailAddress: { address: toEmail } }];
      }

      const graphRes = await fetch('https://graph.microsoft.com/v1.0/me/messages', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messagePayload),
      });
      const data = (await graphRes.json().catch(() => ({}))) as Record<string, unknown>;
      if (!graphRes.ok) {
        res.status(graphRes.status === 401 ? 401 : 502).json({
          error: 'Impossible de créer le brouillon Outlook.',
        });
        return;
      }

      res.status(201).json({
        id: typeof data.id === 'string' ? data.id : '',
        subject,
      });
    } catch {
      res.status(502).json({ error: 'Connexion à Microsoft Graph impossible.' });
    }
  });

  // 6. Send Email via Microsoft Graph (strict Origin check + explicit user confirmation flag)
  router.post('/api/oauth/microsoft/send', async (req: Request, res: Response) => {
    if (!isAllowedOAuthOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Origine de requête non autorisée.' });
      return;
    }
    if (req.body?.confirmed !== true) {
      res.status(400).json({
        error: 'Confirmation explicite de l’utilisateur requise avant tout envoi d’e-mail.',
      });
      return;
    }
    const sessionId = readCookie(req, MS_SESSION_COOKIE_NAME);
    const session = getOutlookSession(sessionId);
    if (!sessionId || !session) {
      res.status(401).json({ error: 'Compte Outlook non connecté.' });
      return;
    }

    const accessToken = await ensureFreshOutlookToken(sessionId, session);
    if (!accessToken) {
      res.clearCookie(MS_SESSION_COOKIE_NAME, BASE_SESSION_COOKIE_OPTIONS);
      res.status(401).json({ error: 'Session Outlook expirée. Veuillez vous reconnecter.' });
      return;
    }

    const toEmail = sanitizeEmailAddress(req.body?.to);
    const subject = sanitizeHeaderLine(req.body?.subject, 240);
    const bodyText = typeof req.body?.body === 'string' ? req.body.body.slice(0, 20000) : '';
    if (!toEmail || !subject) {
      res.status(400).json({ error: 'Destinataire valide et objet requis.' });
      return;
    }

    try {
      const graphRes = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            subject,
            body: { contentType: 'Text', content: bodyText },
            toRecipients: [{ emailAddress: { address: toEmail } }],
          },
          saveToSentItems: true,
        }),
      });
      if (!graphRes.ok) {
        res.status(graphRes.status === 401 ? 401 : 502).json({
          error: 'Impossible d’envoyer l’e-mail via Outlook.',
        });
        return;
      }
      res.json({ sent: true, to: toEmail });
    } catch {
      res.status(502).json({ error: 'Connexion à Microsoft Graph impossible.' });
    }
  });

  return router;
}
