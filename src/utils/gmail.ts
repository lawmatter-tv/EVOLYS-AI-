function encodeUtf8Base64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function encodeBase64Url(input: string): string {
  return encodeUtf8Base64(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sanitizeEmailHeaderValue(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim();
}

function assertValidRecipientEmail(email: string, allowEmpty = false): string {
  const clean = sanitizeEmailHeaderValue(email);
  if (!clean && allowEmpty) return '';
  if (!clean || clean.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
    throw new Error('Adresse e-mail du destinataire invalide.');
  }
  return clean;
}

export interface GmailAttachmentInput {
  filename: string;
  mimeType: string;
  contentBase64: string;
}

function wrapBase64(b64: string): string {
  const clean = String(b64 || '').replace(/[\r\n\s]+/g, '');
  const chunks: string[] = [];
  for (let i = 0; i < clean.length; i += 76) {
    chunks.push(clean.slice(i, i + 76));
  }
  return chunks.join('\r\n');
}

export async function sendApplicationViaGmail(params: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
  senderName?: string;
  replyTo?: string;
  attachments?: GmailAttachmentInput[];
}): Promise<{ id: string; threadId: string }> {
  const cleanTo = assertValidRecipientEmail(params.to, false);
  const cleanReplyTo = params.replyTo ? assertValidRecipientEmail(params.replyTo, true) : '';
  const cleanSubject = sanitizeEmailHeaderValue(params.subject);
  const encodedSubject = `=?UTF-8?B?${encodeUtf8Base64(cleanSubject)}?=`;

  const attachments = (params.attachments || []).filter(
    (att) => att && att.filename && att.contentBase64
  );

  let rawEmail = '';
  if (attachments.length === 0) {
    const headers = [
      `To: ${cleanTo}`,
      cleanReplyTo ? `Reply-To: ${cleanReplyTo}` : '',
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
    ].filter(Boolean);
    rawEmail = `${headers.join('\r\n')}\r\n\r\n${wrapBase64(encodeUtf8Base64(params.body))}`;
  } else {
    const boundary = `evolys_mix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const headers = [
      `To: ${cleanTo}`,
      cleanReplyTo ? `Reply-To: ${cleanReplyTo}` : '',
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
    ].filter(Boolean);

    const parts: string[] = [
      [
        `--${boundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(encodeUtf8Base64(params.body)),
      ].join('\r\n'),
    ];

    for (const att of attachments) {
      const safeFilename = sanitizeEmailHeaderValue(att.filename).replace(/"/g, "'");
      const safeMime = sanitizeEmailHeaderValue(att.mimeType) || 'application/octet-stream';
      parts.push(
        [
          `--${boundary}`,
          `Content-Type: ${safeMime}; name="${safeFilename}"`,
          'Content-Transfer-Encoding: base64',
          `Content-Disposition: attachment; filename="${safeFilename}"`,
          '',
          wrapBase64(att.contentBase64),
        ].join('\r\n')
      );
    }

    parts.push(`--${boundary}--`);
    rawEmail = `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
  }

  const raw = encodeBase64Url(rawEmail);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg = data?.error?.message || `Échec d'envoi Gmail (${response.status})`;
    throw new Error(errMsg);
  }

  return {
    id: String(data.id || ''),
    threadId: String(data.threadId || ''),
  };
}

export async function createDraftViaGmail(params: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string }> {
  const cleanTo = assertValidRecipientEmail(params.to, true);
  const cleanSubject = sanitizeEmailHeaderValue(params.subject);
  const encodedSubject = `=?UTF-8?B?${encodeUtf8Base64(cleanSubject)}?=`;
  const headers = [
    cleanTo ? `To: ${cleanTo}` : '',
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ].filter(Boolean);

  const raw = encodeBase64Url(`${headers.join('\r\n')}\r\n\r\n${params.body}`);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message: { raw } }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || `Échec création brouillon Gmail (${response.status})`);
  }

  return { id: String(data.id || '') };
}
