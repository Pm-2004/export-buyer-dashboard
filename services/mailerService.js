const nodemailer = require('nodemailer');

const MAX_BATCH_SIZE = 20;
const DELAY_MS = 2000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function personalize(template, lead) {
  return (template || '')
    .replace(/\{\{\s*company_name\s*\}\}/gi, lead.company_name || 'Team')
    .replace(/\{\{\s*contact_name\s*\}\}/gi, lead.contact_name || 'Sir/Madam')
    .replace(/\{\{\s*product\s*\}\}/gi, lead.product_category || 'home decor products')
    .replace(/\{\{\s*location\s*\}\}/gi, lead.location || '');
}

function createTransporter() {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    throw new Error('GMAIL_USER or GMAIL_APP_PASSWORD is missing in .env');
  }
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass }
  });
}

async function sendOutreachBatch({ leads, subject, body, attachment, dryRun = true }) {
  const limited = leads.slice(0, MAX_BATCH_SIZE);
  const results = [];
  const transporter = dryRun ? null : createTransporter();

  for (const lead of limited) {
    if (lead.email_status !== 'Valid' || !lead.email) {
      results.push({
        lead_id: lead.id,
        company_name: lead.company_name,
        recipient_email: lead.email || '(missing)',
        subject,
        attachment_name: attachment ? attachment.originalname : '',
        status: 'Skipped',
        error_message: `Email status is ${lead.email_status}`
      });
      continue;
    }

    if (lead.outreach_status === 'Sent') {
      results.push({
        lead_id: lead.id,
        company_name: lead.company_name,
        recipient_email: lead.email,
        subject,
        attachment_name: attachment ? attachment.originalname : '',
        status: 'Skipped',
        error_message: 'Already contacted (duplicate protection)'
      });
      continue;
    }

    const finalSubject = personalize(subject, lead);
    const finalBody = personalize(body, lead);

    if (dryRun) {
      results.push({
        lead_id: lead.id,
        company_name: lead.company_name,
        recipient_email: lead.email,
        subject: finalSubject,
        attachment_name: attachment ? attachment.originalname : '',
        status: 'Dry-Run',
        error_message: ''
      });
      continue;
    }

    try {
      const mailOptions = {
        from: process.env.GMAIL_USER,
        to: lead.email,
        subject: finalSubject,
        text: finalBody
      };

      if (attachment) {
        mailOptions.attachments = [
          {
            filename: attachment.originalname,
            path: attachment.path
          }
        ];
      }

      await transporter.sendMail(mailOptions);
      results.push({
        lead_id: lead.id,
        company_name: lead.company_name,
        recipient_email: lead.email,
        subject: finalSubject,
        attachment_name: attachment ? attachment.originalname : '',
        status: 'Sent',
        error_message: ''
      });

      await sleep(DELAY_MS);
    } catch (err) {
      results.push({
        lead_id: lead.id,
        company_name: lead.company_name,
        recipient_email: lead.email,
        subject: finalSubject,
        attachment_name: attachment ? attachment.originalname : '',
        status: 'Failed',
        error_message: err.message
      });
    }
  }

  return results;
}

module.exports = { sendOutreachBatch };