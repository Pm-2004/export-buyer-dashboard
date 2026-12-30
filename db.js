const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const dbPath = path.join(__dirname, 'export_buyers.db');
const db = new sqlite3.Database(dbPath);

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

function normalizeDomain(rawUrl) {
  if (!rawUrl) return null;
  try {
    const withProto = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    return new URL(withProto).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

async function initDb() {
  await run(`
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      contact_name TEXT DEFAULT '',
      email TEXT UNIQUE,
      phone TEXT DEFAULT '',
      website TEXT DEFAULT '',
      domain TEXT,
      location TEXT DEFAULT '',
      product_category TEXT DEFAULT '',
      source TEXT DEFAULT 'Manual',
      email_status TEXT DEFAULT 'Pending',
      ai_classification TEXT DEFAULT 'Unclassified',
      buyer_type TEXT DEFAULT '',
      ai_reason TEXT DEFAULT '',
      outreach_status TEXT DEFAULT 'Pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS email_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER,
      recipient_email TEXT NOT NULL,
      company_name TEXT DEFAULT '',
      subject TEXT NOT NULL,
      attachment_name TEXT DEFAULT '',
      status TEXT NOT NULL,
      error_message TEXT DEFAULT '',
      sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (lead_id) REFERENCES leads(id)
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS meta_stats (
      key TEXT PRIMARY KEY,
      value INTEGER DEFAULT 0
    )
  `);

  await run(`INSERT OR IGNORE INTO meta_stats (key, value) VALUES ('duplicates_blocked', 0)`);
}

async function insertLead(lead) {
  const companyName = (lead.company_name || '').trim();
  if (!companyName) return { inserted: false, duplicate: false };

  const email = lead.email && lead.email.trim() ? lead.email.trim().toLowerCase() : null;
  const website = (lead.website || '').trim();
  const domain = normalizeDomain(website);
  const location = (lead.location || '').trim();

  // Duplicate check: match by email first, then domain (if no email), then company + location
  let existing = null;
  if (email) {
    existing = await get(`SELECT id FROM leads WHERE email = ?`, [email]);
  } else if (domain) {
    existing = await get(`SELECT id FROM leads WHERE domain = ?`, [domain]);
  } else {
    existing = await get(
      `SELECT id FROM leads WHERE LOWER(company_name) = LOWER(?) AND LOWER(location) = LOWER(?)`,
      [companyName, location]
    );
  }

  if (existing) {
    await run(`UPDATE meta_stats SET value = value + 1 WHERE key = 'duplicates_blocked'`);
    return { inserted: false, duplicate: true };
  }

  const emailStatus = email ? 'Pending' : 'Missing';
  const result = await run(
    `INSERT INTO leads
      (company_name, contact_name, email, phone, website, domain, location, product_category, source, email_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      companyName,
      (lead.contact_name || '').trim(),
      email,
      (lead.phone || '').trim(),
      website,
      domain,
      location,
      (lead.product_category || '').trim(),
      (lead.source || 'Manual').trim(),
      emailStatus
    ]
  );

  return { inserted: true, duplicate: false, id: result.lastID };
}

module.exports = { db, run, get, all, initDb, insertLead, normalizeDomain };