require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');

const { initDb, run, get, all, insertLead } = require('./sql');
const { discoverBuyers } = require('./services/discoveryService');
const { validateEmail } = require('./services/validatorService');
const { classifyLeads } = require('./services/geminiService');
const { sendOutreachBatch } = require('./services/mailerService');

const app = express();
const PORT = process.env.PORT || 3000;

const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// 1. Dashboard KPI Stats
app.get('/api/stats', async (req, res) => {
  try {
    const total = await get(`SELECT COUNT(*) AS count FROM leads`);
    const valid = await get(`SELECT COUNT(*) AS count FROM leads WHERE email_status = 'Valid'`);
    const invalid = await get(`SELECT COUNT(*) AS count FROM leads WHERE email_status = 'Invalid'`);
    const b2b = await get(`SELECT COUNT(*) AS count FROM leads WHERE ai_classification = 'B2B_BUYER'`);
    const individual = await get(`SELECT COUNT(*) AS count FROM leads WHERE ai_classification = 'INDIVIDUAL'`);
    const sent = await get(`SELECT COUNT(*) AS count FROM leads WHERE outreach_status = 'Sent'`);
    const dupes = await get(`SELECT value FROM meta_stats WHERE key = 'duplicates_blocked'`);

    res.json({
      totalLeads: total.count,
      validEmails: valid.count,
      invalidEmails: invalid.count,
      b2bBuyers: b2b.count,
      individualBuyers: individual.count,
      emailsSent: sent.count,
      duplicatesBlocked: dupes ? dupes.value : 0
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Get Leads with Filters
app.get('/api/leads', async (req, res) => {
  try {
    const { email_status, ai_classification, outreach_status, search } = req.query;
    const conditions = [];
    const params = [];

    if (email_status && email_status !== 'ALL') {
      conditions.push(`email_status = ?`);
      params.push(email_status);
    }
    if (ai_classification && ai_classification !== 'ALL') {
      conditions.push(`ai_classification = ?`);
      params.push(ai_classification);
    }
    if (outreach_status && outreach_status !== 'ALL') {
      conditions.push(`outreach_status = ?`);
      params.push(outreach_status);
    }
    if (search && search.trim()) {
      conditions.push(`(company_name LIKE ? OR email LIKE ? OR location LIKE ? OR product_category LIKE ?)`);
      const q = `%${search.trim()}%`;
      params.push(q, q, q, q);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const leads = await all(`SELECT * FROM leads ${whereClause} ORDER BY id DESC`, params);
    res.json(leads);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Automated Buyer Discovery (SerpApi + Website Scraper)
app.post('/api/discover', async (req, res) => {
  try {
    const { product, country, state, city, limit = 10 } = req.body;
    if (!product || !country) {
      return res.status(400).json({ error: 'Product and Country are required.' });
    }

    const discovered = await discoverBuyers({ product, country, state, city, limit: Number(limit) || 10 });
    let inserted = 0;
    let duplicatesSkipped = 0;

    for (const item of discovered) {
      const outcome = await insertLead(item);
      if (outcome.inserted) inserted++;
      else if (outcome.duplicate) duplicatesSkipped++;
    }

    res.json({
      message: `Discovery complete: ${inserted} new leads added, ${duplicatesSkipped} duplicates blocked.`,
      found: discovered.length,
      inserted,
      duplicatesSkipped
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper for CSV import
async function importCsvFile(filePath, defaultSource = 'CSV Upload') {
  const content = fs.readFileSync(filePath, 'utf8');
  const records = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true
  });

  let inserted = 0;
  let duplicatesSkipped = 0;

  for (const row of records) {
    const outcome = await insertLead({
      company_name: row.company_name || row.Company || row.name || '',
      contact_name: row.contact_name || row.Contact || '',
      email: row.email || row.Email || '',
      phone: row.phone || row.Phone || '',
      website: row.website || row.Website || '',
      location: row.location || row.Location || '',
      product_category: row.product_category || row.Product || 'Home Decor',
      source: row.source || defaultSource
    });

    if (outcome.inserted) inserted++;
    else if (outcome.duplicate) duplicatesSkipped++;
  }

  return { totalRows: records.length, inserted, duplicatesSkipped };
}

// 4. Manual CSV Upload
app.post('/api/upload-csv', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No CSV file uploaded.' });
  try {
    const result = await importCsvFile(req.file.path, 'CSV Upload');
    res.json({
      message: `Imported ${result.inserted} leads (${result.duplicatesSkipped} duplicates blocked).`,
      ...result
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
  }
});

// 5. One-Click Load Sample Leads
app.post('/api/seed-demo', async (req, res) => {
  try {
    const samplePath = path.join(__dirname, 'sample_leads.csv');
    if (!fs.existsSync(samplePath)) {
      return res.status(404).json({ error: 'sample_leads.csv not found.' });
    }
    const result = await importCsvFile(samplePath, 'Sample Dataset');
    res.json({
      message: `Loaded ${result.inserted} sample leads (${result.duplicatesSkipped} duplicates blocked).`,
      ...result
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Validate Emails (Regex + DNS MX)
app.post('/api/leads/validate', async (req, res) => {
  try {
    const leads = await all(`SELECT id, email FROM leads WHERE email_status = 'Pending'`);
    let validCount = 0;
    let invalidCount = 0;

    for (const lead of leads) {
      const check = await validateEmail(lead.email);
      await run(`UPDATE leads SET email_status = ? WHERE id = ?`, [check.status, lead.id]);
      if (check.status === 'Valid') validCount++;
      else invalidCount++;
    }

    res.json({
      message: `Validated ${leads.length} leads: ${validCount} Valid, ${invalidCount} Invalid.`,
      checked: leads.length,
      validCount,
      invalidCount
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Classify Leads with Gemini AI
app.post('/api/leads/classify', async (req, res) => {
  try {
    const leads = await all(
      `SELECT id, company_name, email, website, location, product_category
       FROM leads WHERE ai_classification = 'Unclassified' LIMIT 30`
    );

    if (leads.length === 0) {
      return res.json({ message: 'All leads are already classified.', classified: 0 });
    }

    const classifications = await classifyLeads(leads);
    let updated = 0;

    for (const item of classifications) {
      await run(
        `UPDATE leads SET ai_classification = ?, buyer_type = ?, ai_reason = ? WHERE id = ?`,
        [item.classification || 'Unclassified', item.buyer_type || '', item.reason || '', item.id]
      );
      updated++;
    }

    res.json({
      message: `Gemini AI classified ${updated} leads.`,
      classified: updated
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. Send Gmail Outreach with Optional Product Presentation PDF
app.post('/api/outreach/send', upload.single('attachment'), async (req, res) => {
  try {
    const leadIds = JSON.parse(req.body.leadIds || '[]');
    const subject = (req.body.subject || '').trim();
    const body = (req.body.body || '').trim();
    const dryRun = req.body.dryRun === 'true';

    if (!Array.isArray(leadIds) || leadIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one lead.' });
    }
    if (!subject || !body) {
      return res.status(400).json({ error: 'Email subject and body are required.' });
    }

    const placeholders = leadIds.map(() => '?').join(',');
    const leads = await all(`SELECT * FROM leads WHERE id IN (${placeholders})`, leadIds);

    const results = await sendOutreachBatch({
      leads,
      subject,
      body,
      attachment: req.file || null,
      dryRun
    });

    for (const r of results) {
      await run(
        `INSERT INTO email_history (lead_id, recipient_email, company_name, subject, attachment_name, status, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [r.lead_id, r.recipient_email, r.company_name, r.subject, r.attachment_name, r.status, r.error_message]
      );

      if (r.status === 'Sent' || r.status === 'Failed') {
        await run(`UPDATE leads SET outreach_status = ? WHERE id = ?`, [r.status, r.lead_id]);
      }
    }

    const sentCount = results.filter((r) => r.status === 'Sent').length;
    const dryCount = results.filter((r) => r.status === 'Dry-Run').length;
    const skippedCount = results.filter((r) => r.status === 'Skipped').length;

    res.json({
      message: dryRun
        ? `Dry-Run complete: ${dryCount} ready to send, ${skippedCount} skipped.`
        : `Outreach complete: ${sentCount} sent, ${skippedCount} skipped.`,
      results
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
  }
});

// 9. Email History
app.get('/api/history', async (req, res) => {
  try {
    const rows = await all(`SELECT * FROM email_history ORDER BY id DESC LIMIT 100`);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Export Leads to CSV (Excel-ready)
app.get('/api/export-csv', async (req, res) => {
  try {
    const leads = await all(`SELECT * FROM leads ORDER BY id DESC`);
    const headers = [
      'id', 'company_name', 'contact_name', 'email', 'phone', 'website',
      'location', 'product_category', 'source', 'email_status',
      'ai_classification', 'buyer_type', 'ai_reason', 'outreach_status'
    ];
    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...leads.map((row) => headers.map((h) => escapeCsv(row[h])).join(','))
    ];

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="export_buyers.csv"');
    res.send(lines.join('\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 10b. Add Single Buyer Manually
app.post('/api/leads/manual', async (req, res) => {
  try {
    const { company_name, contact_name, email, phone, website, location, product_category, source } = req.body;
    if (!company_name || !company_name.trim()) {
      return res.status(400).json({ error: 'Company name is required.' });
    }
    const outcome = await insertLead({
      company_name,
      contact_name,
      email,
      phone,
      website,
      location,
      product_category: product_category || 'Home Decor',
      source: source || 'Direct Entry'
    });
    if (outcome.duplicate) {
      return res.status(409).json({ error: 'This buyer already exists in your ledger (duplicate blocked).' });
    }
    res.json({ message: `Added ${company_name.trim()} to your buyer ledger.`, id: outcome.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 11. Delete Lead & Reset Demo
app.delete('/api/leads/:id', async (req, res) => {
  try {
    await run(`DELETE FROM leads WHERE id = ?`, [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reset-demo', async (req, res) => {
  try {
    await run(`DELETE FROM email_history`);
    await run(`DELETE FROM leads`);
    await run(`UPDATE meta_stats SET value = 0 WHERE key = 'duplicates_blocked'`);
    res.json({ message: 'Database reset successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Export Buyer Dashboard running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize DB:', err);
    process.exit(1);
  });