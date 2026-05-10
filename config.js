require('dotenv').config();

module.exports = {
    SUPABASE_URL:       process.env.SUPABASE_URL,
    SUPABASE_KEY:       process.env.SUPABASE_KEY,
    POLL_INTERVAL_MS:   parseInt(process.env.IMAP_POLL_INTERVAL_MS || '120000', 10), // 2 min default
};
