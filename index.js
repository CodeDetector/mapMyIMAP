const imapService   = require('./imapService');
const imapProcessor = require('./processor');

async function run() {
    console.log('📧 Starting Omni-Brain: IMAP Email Container…');
    imapProcessor.connectToEmail();
}

if (require.main === module) run();

module.exports = { imapService, imapProcessor, run };
