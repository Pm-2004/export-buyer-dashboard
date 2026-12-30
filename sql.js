const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const dbPath = path.join(__dirname, 'export_buyers.db');
let db = null;

function saveDb() {
  if (!db) return;
  const data = db.export();
  fs.writeFileSync(dbPath, Buffer.from(data));
}

async function run(sql, params = []) {
  db.run(sql, params);
  const res = db.exec('SELECT last_insert_rowid() AS id');
  const lastID = res.length && res[0].values.length ? res[0].values[0][0] : null;
  saveDb();
  return { lastID };
}

async function all(sql, params = []) {
  const stmt = db.prepare(sql);
  if (params && params.length) stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0] || undefined;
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
  const SQL = await initSqlJs();
  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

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

async function bulkInsertLeads(leads) {
  const existingRows = await all(`SELECT email, domain FROM leads`);
  const existingEmails = new Set(existingRows.map((r) => r.email).filter(Boolean));
  const existingDomains = new Set(existingRows.map((r) => r.domain).filter(Boolean));

  let inserted = 0;
  let duplicatesSkipped = 0;

  db.run('BEGIN TRANSACTION');
  const stmt = db.prepare(
    `INSERT INTO leads
      (company_name, contact_name, email, phone, website, domain, location, product_category, source, email_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  try {
    for (const lead of leads) {
      const companyName = (lead.company_name || '').trim();
      if (!companyName) continue;

      const email = lead.email && lead.email.trim() ? lead.email.trim().toLowerCase() : null;
      const website = (lead.website || '').trim();
      const domain = normalizeDomain(website);

      if ((email && existingEmails.has(email)) || (!email && domain && existingDomains.has(domain))) {
        duplicatesSkipped++;
        continue;
      }

      if (email) existingEmails.add(email);
      if (domain) existingDomains.add(domain);

      stmt.run([
        companyName,
        (lead.contact_name || '').trim(),
        email,
        (lead.phone || '').trim(),
        website,
        domain,
        (lead.location || '').trim(),
        (lead.product_category || '').trim(),
        (lead.source || 'Manual').trim(),
        email ? 'Pending' : 'Missing'
      ]);
      inserted++;
    }

    if (duplicatesSkipped > 0) {
      db.run(`UPDATE meta_stats SET value = value + ? WHERE key = 'duplicates_blocked'`, [duplicatesSkipped]);
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  } finally {
    stmt.free();
  }

  saveDb();
  return { inserted, duplicatesSkipped };
}

async function bulkUpdateEmailStatuses(updates) {
  db.run('BEGIN TRANSACTION');
  const stmt = db.prepare(`UPDATE leads SET email_status = ? WHERE id = ?`);
  try {
    for (const u of updates) {
      stmt.run([u.status, u.id]);
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  } finally {
    stmt.free();
  }
  saveDb();
}

module.exports = { run, get, all, initDb, insertLead, bulkInsertLeads, bulkUpdateEmailStatuses, normalizeDomain };