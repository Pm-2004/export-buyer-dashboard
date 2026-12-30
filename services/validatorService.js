const dns = require('dns').promises;

const SYNTAX_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

async function validateEmail(email) {
  if (!email || !email.trim()) {
    return { status: 'Missing', reason: 'No email provided' };
  }

  const cleaned = email.trim().toLowerCase();
  if (!SYNTAX_REGEX.test(cleaned)) {
    return { status: 'Invalid', reason: 'Invalid email format' };
  }

  const domain = cleaned.split('@')[1];
  try {
    const records = await dns.resolveMx(domain);
    if (records && records.length > 0) {
      return { status: 'Valid', reason: 'MX records verified' };
    }
    return { status: 'Invalid', reason: 'No MX records found' };
  } catch {
    return { status: 'Invalid', reason: 'Domain unreachable or no MX record' };
  }
}

module.exports = { validateEmail };