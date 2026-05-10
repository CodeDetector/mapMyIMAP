const { createClient } = require('@supabase/supabase-js');
const config = require('./config');

class ImapSupabaseService {
    constructor() {
        if (!config.SUPABASE_URL || !config.SUPABASE_KEY) {
            console.error('❌ IMAP Feeder: Supabase credentials missing in .env');
            this.client = null;
        } else {
            this.client = createClient(config.SUPABASE_URL, config.SUPABASE_KEY);
            console.log('✅ IMAP Feeder: Supabase client initialized.');
        }
    }

    // Returns [{ employee_id, credentials }] for all employees with IMAP credentials saved.
    async getImapEmployees() {
        if (!this.client) return [];
        try {
            const { data, error } = await this.client
                .from('vault_credentials')
                .select('employee_id, token_data')
                .eq('provider', 'imap');

            if (error) throw error;
            if (!data || data.length === 0) return [];

            return data.map(r => ({
                employee_id: r.employee_id,
                credentials: r.token_data,
            }));
        } catch (err) {
            console.error('❌ getImapEmployees failed:', err.message);
            return [];
        }
    }

    // Resolve an email address to an employee id.
    async getEmployeeId(email) {
        if (!this.client || !email) return null;
        try {
            const { data, error } = await this.client
                .from('employees')
                .select('id')
                .eq('emailId', email)
                .maybeSingle();
            if (error || !data) return null;
            return data.id;
        } catch { return null; }
    }

    // Resolve an email address to a row id in 'clients' or 'suppliers'.
    async getIdByEmail(email, table) {
        if (!this.client || !email) return null;
        try {
            const { data, error } = await this.client
                .from(table)
                .select('id')
                .contains('emailId', [email])
                .maybeSingle();
            if (error || !data) return null;
            return data.id;
        } catch { return null; }
    }

    // Insert one email into the emails table (with dedup via hash).
    async logEmailToDatabase(emailData) {
        if (!this.client) return;
        try {
            if (emailData.hash) {
                const { data: existing } = await this.client
                    .from('emails')
                    .select('id')
                    .eq('hash', emailData.hash)
                    .maybeSingle();
                if (existing) {
                    console.log(`⏭️ IMAP: duplicate hash ${String(emailData.hash).substring(0, 10)}… skipping.`);
                    return;
                }
            }

            const { error } = await this.client.from('emails').insert([{
                sender:       emailData.sender,
                receiver:     emailData.receiver,
                message:      emailData.message,
                employeeId:   emailData.employeeId,
                oppositionId: emailData.oppositionId  || null,
                mediaHash:    emailData.mediaHash     || null,
                mediaUrl:     emailData.mediaUrl      || null,
                hash:         emailData.hash          || null,
                threadId:     emailData.threadId      || null,
            }]);

            if (error) console.error('❌ IMAP logEmailToDatabase error:', error.message);
            else       console.log(`✅ IMAP: email logged (hash ${String(emailData.hash).substring(0, 10)}…)`);
        } catch (err) {
            console.error('❌ IMAP logEmailToDatabase failed:', err.message);
        }
    }

    // Upload a Buffer to Supabase Storage and return the public URL.
    async uploadFile(bucket, path, buffer, mimeType) {
        if (!this.client) return null;
        try {
            const { error } = await this.client.storage
                .from(bucket)
                .upload(path, buffer, { contentType: mimeType, upsert: true });
            if (error) throw error;
            const { data } = this.client.storage.from(bucket).getPublicUrl(path);
            return data?.publicUrl || null;
        } catch (err) {
            console.warn('⚠️ IMAP uploadFile error:', err.message);
            return null;
        }
    }
}

module.exports = new ImapSupabaseService();
