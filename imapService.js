const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const crypto = require('crypto');

function buildClient(credentials) {
    return new ImapFlow({
        host:   credentials.host,
        port:   credentials.port || 993,
        secure: credentials.secure !== false,
        auth:   { user: credentials.user, pass: credentials.pass },
        logger: false,
        tls:    { rejectUnauthorized: false },
    });
}

// Convert an arbitrary string (e.g. Message-ID header) to a signed 64-bit integer string
// suitable for Supabase's bigint columns.
function headerToBigInt(str) {
    const hex = crypto.createHash('sha256').update(String(str)).digest('hex').substring(0, 15);
    return BigInt.asIntN(64, BigInt('0x' + hex)).toString();
}

// Quick connect + logout — throws if credentials are wrong or host unreachable.
async function testConnection(credentials) {
    const client = buildClient(credentials);
    await client.connect();
    await client.logout();
    return true;
}

// Fetch all UNSEEN messages from INBOX, mark them as SEEN, return normalised array.
// Returned shape mirrors gmailService.listNewEmails() so the processor is interchangeable.
async function fetchNewEmails(credentials) {
    const client = buildClient(credentials);
    await client.connect();

    const emails = [];
    const lock = await client.getMailboxLock('INBOX');

    try {
        // Search for unseen UIDs
        const unseenUids = await client.search({ seen: false }, { uid: true });
        if (!unseenUids || unseenUids.length === 0) return emails;

        for await (const msg of client.fetch(unseenUids, { source: true, uid: true }, { uid: true })) {
            try {
                const parsed = await simpleParser(msg.source);

                const fromText      = parsed.from?.text  || '';
                const toText        = parsed.to?.text    || '';
                const subject       = parsed.subject     || '';
                const body          = parsed.text        || '';
                const uid           = msg.uid.toString();
                const msgId         = parsed.headers?.get('message-id') || uid;
                const inReplyTo     = parsed.headers?.get('in-reply-to') || msgId;

                // Dedup hash — same formula as gmailService processor
                const ctxStr    = `${fromText}|${toText}|${subject}|${body.substring(0, 200)}|${uid}`;
                const fullHex   = crypto.createHash('sha256').update(ctxStr).digest('hex');
                const numericHash = BigInt.asIntN(64, BigInt('0x' + fullHex.substring(0, 15))).toString();

                emails.push({
                    id:          uid,
                    threadId:    headerToBigInt(inReplyTo),
                    subject,
                    from:        fromText,
                    to:          toText,
                    deliveredTo: toText,
                    body,
                    attachments: (parsed.attachments || []).map(a => ({
                        id:       a.checksum || a.filename,
                        filename: a.filename,
                        mimeType: a.contentType,
                        size:     a.size,
                        content:  a.content,   // Buffer — already downloaded
                    })),
                    timestamp: (parsed.date || new Date()).getTime().toString(),
                    hash:      numericHash,
                });

                // Mark as read
                await client.messageFlagsAdd({ uid: msg.uid }, ['\\Seen'], { uid: true });
            } catch (parseErr) {
                console.warn(`⚠️ IMAP: could not parse UID ${msg.uid}:`, parseErr.message);
            }
        }
    } finally {
        lock.release();
    }

    await client.logout();
    return emails;
}

module.exports = { testConnection, fetchNewEmails };
