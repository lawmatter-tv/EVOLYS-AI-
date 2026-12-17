import crypto from 'crypto';
import { assertPublicHostnameResolvesSafely } from './aiEngine.js';

export interface VapidKeysPair {
  publicKey: string;
  privateKey: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  updatedAt: string;
}

export function generateVapidKeys(): VapidKeysPair {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    publicKey: ecdh.getPublicKey(undefined, 'uncompressed').toString('base64url'),
    privateKey: ecdh.getPrivateKey().toString('base64url'),
  };
}

function createVapidAuthHeader(
  endpoint: string,
  vapid: VapidKeysPair & { subject: string }
): string {
  const parsedUrl = new URL(endpoint);
  const audience = `${parsedUrl.protocol}//${parsedUrl.host}`;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;

  const pubRaw = Buffer.from(vapid.publicKey, 'base64url');
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error('Invalid VAPID public key');
  }
  const x = pubRaw.subarray(1, 33).toString('base64url');
  const y = pubRaw.subarray(33, 65).toString('base64url');
  const d = vapid.privateKey;

  const privateKeyObj = crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d,
    },
    format: 'jwk',
  });

  const headerB64 = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const payloadB64 = Buffer.from(
    JSON.stringify({
      aud: audience,
      exp,
      sub: vapid.subject,
    })
  ).toString('base64url');

  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = crypto
    .sign('sha256', Buffer.from(signingInput, 'utf8'), {
      key: privateKeyObj,
      dsaEncoding: 'ieee-p1363',
    })
    .toString('base64url');

  return `vapid t=${signingInput}.${signature}, k=${vapid.publicKey}`;
}

export function encryptWebPushPayload(
  payloadJson: string,
  p256dhB64: string,
  authB64: string
): Buffer {
  const uaPublic = Buffer.from(p256dhB64, 'base64url');
  const authSecret = Buffer.from(authB64, 'base64url');

  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid client p256dh key');
  }
  if (authSecret.length < 16) {
    throw new Error('Invalid client auth secret');
  }

  const serverEcdh = crypto.createECDH('prime256v1');
  serverEcdh.generateKeys();
  const asPublic = serverEcdh.getPublicKey(undefined, 'uncompressed');
  const sharedSecret = serverEcdh.computeSecret(uaPublic);

  const salt = crypto.randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));

  const cek = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12)
  );

  // RFC 8188 final record delimiter 0x02
  const plaintext = Buffer.concat([Buffer.from(payloadJson, 'utf8'), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // RFC 8188 header: salt (16) + rs (4) + idlen (1) + keyid (65)
  const rsBuf = Buffer.alloc(4);
  rsBuf.writeUInt32BE(4096, 0);
  const idLenBuf = Buffer.from([asPublic.length]);

  return Buffer.concat([salt, rsBuf, idLenBuf, asPublic, ciphertext, authTag]);
}

export async function validateWebPushEndpointUrl(endpoint: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(endpoint || '').trim());
  } catch {
    throw new Error('Invalid push endpoint URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Push endpoint must use HTTPS');
  }
  await assertPublicHostnameResolvesSafely(parsed.hostname);
  return parsed;
}

export async function sendWebPushNotification(
  subscription: PushSubscriptionRecord,
  payload: Record<string, unknown>,
  vapid: VapidKeysPair & { subject: string }
): Promise<{ ok: boolean; status: number; gone?: boolean }> {
  try {
    const parsedEndpoint = await validateWebPushEndpointUrl(subscription.endpoint);
    const body = encryptWebPushPayload(
      JSON.stringify(payload),
      subscription.keys.p256dh,
      subscription.keys.auth
    );
    const authorization = createVapidAuthHeader(parsedEndpoint.toString(), vapid);

    const resp = await fetch(parsedEndpoint.toString(), {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '2419200', // Keep queued up to 28 days for offline devices
        Urgency: 'high',
      },
      body: new Uint8Array(body),
    });

    if (resp.status === 404 || resp.status === 410) {
      return { ok: false, status: resp.status, gone: true };
    }
    return { ok: resp.ok, status: resp.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
