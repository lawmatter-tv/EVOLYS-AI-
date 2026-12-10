import crypto from 'node:crypto';
import tls from 'node:tls';
import nodemailer from 'nodemailer';

function deriveSecretKey(secretSeed: string): Buffer {
  return crypto.createHash('sha256').update(`evolys-gmail-bridge:${secretSeed}`).digest();
}

export function encryptGmailAppSecret(rawPassword: string, secretSeed: string): string {
  const key = deriveSecretKey(secretSeed);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(rawPassword, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptGmailAppSecret(token: string, secretSeed: string): string {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return '';
  try {
    const [ivB64, tagB64, encB64] = parts;
    const key = deriveSecretKey(secretSeed);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(encB64, 'base64url')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

export function normalizeGoogleAppPassword(raw: string): string {
  return String(raw || '').replace(/[\s-]+/g, '').trim();
}

export async function verifyUserGmailAppCredentials(params: {
  gmailEmail: string;
  appPassword: string;
}): Promise<void> {
  const cleanEmail = String(params.gmailEmail || '').trim().toLowerCase();
  const cleanPass = normalizeGoogleAppPassword(params.appPassword);
  if (!cleanEmail || !cleanEmail.includes('@') || cleanPass.length < 8) {
    throw new Error(
      'Veuillez renseigner une adresse Gmail valide et votre clé d’application Google (16 caractères).'
    );
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    connectionTimeout: 10000,
    greetingTimeout: 8000,
    auth: {
      user: cleanEmail,
      pass: cleanPass,
    },
  });

  try {
    await transporter.verify();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    if (
      rawMsg.includes('535') ||
      rawMsg.includes('Invalid login') ||
      rawMsg.includes('Username and Password not accepted')
    ) {
      throw new Error(
        'Clé d’application Google refusée par Gmail. Vérifiez que la validation en 2 étapes est activée et utilisez le mot de passe d’application à 16 lettres (pas votre mot de passe Gmail habituel).'
      );
    }
    throw new Error(
      `Connexion Gmail impossible : ${rawMsg || 'vérifiez votre adresse et votre clé d’application.'}`
    );
  }
}

export async function buildDraftMimeBuffer(params: {
  fromEmail: string;
  fromName: string;
  toEmail?: string;
  subject: string;
  bodyText: string;
  attachments?: Array<{ filename: string; content: string | Buffer; contentType?: string }>;
}): Promise<Buffer> {
  const composer = nodemailer.createTransport({
    streamTransport: true,
    newline: 'crlf',
    buffer: true,
  });

  const info = await composer.sendMail({
    from: params.fromName ? `"${params.fromName.replace(/"/g, '')}" <${params.fromEmail}>` : params.fromEmail,
    to: params.toEmail && params.toEmail.includes('@') ? params.toEmail : undefined,
    subject: params.subject,
    text: params.bodyText,
    attachments: (params.attachments || []).map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: a.contentType || 'text/plain; charset=utf-8',
    })),
  });

  if (Buffer.isBuffer(info.message)) {
    return info.message;
  }
  return Buffer.from(String(info.message || ''), 'utf8');
}

function escapeImapQuoted(val: string): string {
  return `"${String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export async function appendDraftToGmailImap(params: {
  gmailEmail: string;
  appPassword: string;
  rawMime: Buffer;
}): Promise<{ folderUsed: string }> {
  const cleanEmail = String(params.gmailEmail || '').trim().toLowerCase();
  const cleanPass = normalizeGoogleAppPassword(params.appPassword);

  return new Promise((resolve, reject) => {
    let settled = false;
    let bufferStr = '';
    let step: 'greeting' | 'login' | 'list' | 'append_wait' | 'append_done' | 'logout' = 'greeting';
    let detectedDraftsFolder = '[Gmail]/Drafts';
    const listLines: string[] = [];

    const socket = tls.connect({
      host: 'imap.gmail.com',
      port: 993,
      servername: 'imap.gmail.com',
      rejectUnauthorized: true,
    });

    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error('Délai dépassé lors de la création du brouillon dans Gmail.'));
    }, 15000);

    const finishOk = (folderUsed: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      try {
        socket.end();
      } catch {
        // ignore
      }
      resolve({ folderUsed });
    };

    const finishErr = (msg: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      reject(new Error(msg));
    };

    const processLines = () => {
      while (true) {
        const idx = bufferStr.indexOf('\r\n');
        if (idx === -1) break;
        const line = bufferStr.slice(0, idx);
        bufferStr = bufferStr.slice(idx + 2);

        if (step === 'greeting') {
          if (line.startsWith('* OK')) {
            step = 'login';
            socket.write(`A1 LOGIN ${escapeImapQuoted(cleanEmail)} ${escapeImapQuoted(cleanPass)}\r\n`);
          } else if (line.startsWith('* NO') || line.startsWith('* BAD')) {
            finishErr('Serveur Gmail IMAP indisponible pour ce compte.');
            return;
          }
        } else if (step === 'login') {
          if (line.startsWith('A1 OK')) {
            step = 'list';
            socket.write('A2 LIST "" "*"\r\n');
          } else if (line.startsWith('A1 NO') || line.startsWith('A1 BAD')) {
            finishErr(
              'Authentification Gmail refusée. Vérifiez votre adresse Gmail et votre clé d’application à 16 caractères.'
            );
            return;
          }
        } else if (step === 'list') {
          if (line.startsWith('* LIST')) {
            listLines.push(line);
          } else if (line.startsWith('A2 OK')) {
            for (const l of listLines) {
              if (/\\Drafts/i.test(l)) {
                const match = l.match(/"([^"]+)"\s*$/);
                if (match && match[1]) {
                  detectedDraftsFolder = match[1];
                  break;
                }
              }
            }
            step = 'append_wait';
            socket.write(
              `A3 APPEND ${escapeImapQuoted(detectedDraftsFolder)} (\\Draft \\Seen) {${params.rawMime.length}}\r\n`
            );
          } else if (line.startsWith('A2 NO') || line.startsWith('A2 BAD')) {
            finishErr('Impossible de localiser le dossier Brouillons dans Gmail.');
            return;
          }
        } else if (step === 'append_wait') {
          if (line.startsWith('+')) {
            step = 'append_done';
            socket.write(params.rawMime);
            socket.write('\r\n');
          } else if (line.startsWith('A3 NO') || line.startsWith('A3 BAD')) {
            // Fallback try French folder name once if [Gmail]/Drafts didn't match
            if (detectedDraftsFolder === '[Gmail]/Drafts') {
              detectedDraftsFolder = '[Gmail]/Brouillons';
              socket.write(
                `A3 APPEND ${escapeImapQuoted(detectedDraftsFolder)} (\\Draft \\Seen) {${params.rawMime.length}}\r\n`
              );
            } else {
              finishErr('Impossible d’enregistrer le brouillon dans Gmail.');
              return;
            }
          }
        } else if (step === 'append_done') {
          if (line.startsWith('A3 OK')) {
            step = 'logout';
            socket.write('A4 LOGOUT\r\n');
            finishOk(detectedDraftsFolder);
            return;
          } else if (line.startsWith('A3 NO') || line.startsWith('A3 BAD')) {
            finishErr('Gmail a refusé l’enregistrement du brouillon.');
            return;
          }
        }
      }
    };

    socket.on('data', (chunk: Buffer) => {
      bufferStr += chunk.toString('utf8');
      processLines();
    });

    socket.on('error', (err) => {
      finishErr(err?.message || 'Erreur réseau lors de la connexion à Gmail.');
    });

    socket.on('close', () => {
      if (!settled && step !== 'logout') {
        finishErr('Connexion interrompue avec Gmail.');
      }
    });
  });
}
