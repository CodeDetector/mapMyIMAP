const crypto       = require('crypto');
const imapService  = require('./imapService');
const supabase     = require('./supabaseService');
const config       = require('./config');

const extractEmail = str => {
    if (!str) return null;
    const match = str.match(/<([^>]+)>/) || [null, str];
    return match[1].trim().toLowerCase();
};

async function processEmail(email, employeeId) {
    const senderAddress   = extractEmail(email.from);
    const receiverAddress = extractEmail(email.deliveredTo || email.to);

    // Resolve the "other side" to an existing entity
    let oppositionId = await supabase.getEmployeeId(senderAddress === (email.employeeEmail || '') ? receiverAddress : senderAddress);
    if (!oppositionId) oppositionId = await supabase.getIdByEmail(senderAddress, 'clients');
    if (!oppositionId) oppositionId = await supabase.getIdByEmail(senderAddress, 'suppliers');

    let mediaHash = null;
    let mediaUrl  = null;

    // Attachments are already in-memory (Buffer) — no second round-trip needed
    if (email.attachments && email.attachments.length > 0) {
        try {
            const att    = email.attachments[0];
            const buffer = att.content;
            if (buffer && buffer.length > 0) {
                mediaHash = crypto.createHash('sha256').update(buffer).digest('hex');
                const fileName = `imap_${employeeId}_${att.filename || 'attachment'}`;
                const url = await supabase.uploadFile('artifacts', fileName, buffer, att.mimeType);
                if (url) mediaUrl = url;
            }
        } catch (e) {
            console.warn(`⚠️ IMAP: attachment upload error for UID ${email.id}:`, e.message);
        }
    }

    await supabase.logEmailToDatabase({
        sender:       senderAddress,
        receiver:     receiverAddress,
        message:      `Subject: ${email.subject}\n\n${email.body}`,
        employeeId,
        oppositionId,
        mediaHash,
        mediaUrl,
        hash:     email.hash,
        threadId: email.threadId,
    });
}

async function pollEmployee(employeeId, credentials) {
    console.log(`📬 IMAP: polling inbox for employee ${employeeId} (${credentials.user})…`);
    try {
        const emails = await imapService.fetchNewEmails(credentials);
        if (emails.length === 0) return;
        console.log(`   ↳ ${emails.length} new email(s) found.`);
        for (const email of emails) {
            await processEmail(email, employeeId);
        }
    } catch (err) {
        console.error(`❌ IMAP: poll failed for employee ${employeeId}:`, err.message);
    }
}

async function pollAll() {
    const employees = await supabase.getImapEmployees();
    if (employees.length === 0) return;
    console.log(`🔍 IMAP Feeder: polling ${employees.length} inbox(es)…`);
    await Promise.all(employees.map(e => pollEmployee(e.employee_id, e.credentials)));
    console.log('✅ IMAP Feeder: polling cycle complete.');
}

function connectToEmail() {
    console.log('📬 IMAP Feeder: starting polling loop (interval:', config.POLL_INTERVAL_MS, 'ms)');
    pollAll();
    setInterval(pollAll, config.POLL_INTERVAL_MS);
}

module.exports = { connectToEmail };
