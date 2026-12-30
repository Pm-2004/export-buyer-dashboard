let allLeads = [];
let selectedIds = new Set();
let pipelineChart = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showBanner(message, type = 'info') {
  const banner = document.getElementById('statusBanner');
  const styles = {
    info: 'bg-sky-50 text-sky-800 border-sky-200',
    success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    error: 'bg-rose-50 text-rose-800 border-rose-200'
  };
  banner.className = `rounded-lg px-4 py-3 text-sm font-medium border ${styles[type] || styles.info}`;
  banner.textContent = message;
  banner.classList.remove('hidden');
}

function badge(text, color) {
  const map = {
    green: 'bg-emerald-100 text-emerald-800',
    red: 'bg-rose-100 text-rose-800',
    blue: 'bg-indigo-100 text-indigo-800',
    yellow: 'bg-amber-100 text-amber-800',
    gray: 'bg-slate-100 text-slate-700',
    sky: 'bg-sky-100 text-sky-800'
  };
  return `<span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium ${map[color] || map.gray}">${escapeHtml(text)}</span>`;
}

function updateSelectedCount() {
  document.getElementById('selectedCount').textContent = selectedIds.size;
}

async function fetchStats() {
  const res = await fetch('/api/stats');
  const stats = await res.json();

  document.getElementById('kpiTotal').textContent = stats.totalLeads;
  document.getElementById('kpiValid').textContent = stats.validEmails;
  document.getElementById('kpiB2b').textContent = stats.b2bBuyers;
  document.getElementById('kpiDupes').textContent = stats.duplicatesBlocked;
  document.getElementById('kpiSent').textContent = stats.emailsSent;

  const ctx = document.getElementById('pipelineChart').getContext('2d');
  const dataValues = [
    stats.totalLeads,
    stats.validEmails,
    stats.b2bBuyers,
    stats.duplicatesBlocked,
    stats.emailsSent
  ];

  if (pipelineChart) {
    pipelineChart.data.datasets[0].data = dataValues;
    pipelineChart.update();
  } else {
    pipelineChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Total', 'Valid', 'B2B AI', 'Dupes', 'Sent'],
        datasets: [{
          label: 'Count',
          data: dataValues,
          backgroundColor: ['#334155', '#10b981', '#6366f1', '#f59e0b', '#0284c7'],
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
      }
    });
  }
}

async function fetchLeads() {
  const params = new URLSearchParams({
    search: document.getElementById('filterSearch').value,
    email_status: document.getElementById('filterEmailStatus').value,
    ai_classification: document.getElementById('filterAi').value,
    outreach_status: document.getElementById('filterOutreach').value
  });

  const res = await fetch(`/api/leads?${params.toString()}`);
  allLeads = await res.json();
  renderLeads();
}

function renderLeads() {
  const tbody = document.getElementById('leadsTableBody');
  if (allLeads.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">No leads match your current filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = allLeads.map((lead) => {
    const emailColor = lead.email_status === 'Valid' ? 'green' : lead.email_status === 'Invalid' ? 'red' : 'yellow';
    const aiColor = lead.ai_classification === 'B2B_BUYER' ? 'blue' : lead.ai_classification === 'INDIVIDUAL' ? 'yellow' : lead.ai_classification === 'IRRELEVANT' ? 'red' : 'gray';
    const outreachColor = lead.outreach_status === 'Sent' ? 'sky' : lead.outreach_status === 'Failed' ? 'red' : 'gray';

    return `
      <tr class="hover:bg-slate-50">
        <td class="px-3 py-3">
          <input type="checkbox" class="lead-checkbox" data-id="${lead.id}" ${selectedIds.has(lead.id) ? 'checked' : ''} />
        </td>
        <td class="px-3 py-3">
          <div class="font-medium text-slate-900">${escapeHtml(lead.company_name)}</div>
          <div class="text-xs text-slate-500">${escapeHtml(lead.source)}${lead.website ? ` • <a href="${escapeHtml(lead.website)}" target="_blank" class="text-indigo-600 hover:underline">Website</a>` : ''}</div>
        </td>
        <td class="px-3 py-3">
          <div class="text-slate-800">${escapeHtml(lead.email || '—')}</div>
          <div class="text-xs text-slate-500">${escapeHtml(lead.phone || '')} ${lead.contact_name ? `(${escapeHtml(lead.contact_name)})` : ''}</div>
        </td>
        <td class="px-3 py-3">
          <div class="text-slate-800">${escapeHtml(lead.location || '—')}</div>
          <div class="text-xs text-slate-500">${escapeHtml(lead.product_category || '')}</div>
        </td>
        <td class="px-3 py-3">${badge(lead.email_status, emailColor)}</td>
        <td class="px-3 py-3">
          <div>${badge(lead.ai_classification, aiColor)} ${lead.buyer_type ? `<span class="text-xs text-slate-500 ml-1">${escapeHtml(lead.buyer_type)}</span>` : ''}</div>
          ${lead.ai_reason ? `<div class="text-xs text-slate-500 mt-0.5 max-w-xs">${escapeHtml(lead.ai_reason)}</div>` : ''}
        </td>
        <td class="px-3 py-3">${badge(lead.outreach_status, outreachColor)}</td>
        <td class="px-3 py-3">
          <button class="delete-btn text-xs text-rose-600 hover:underline" data-id="${lead.id}">Delete</button>
        </td>
      </tr>
    `;
  }).join('');

  document.querySelectorAll('.lead-checkbox').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const id = Number(e.target.dataset.id);
      if (e.target.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      updateSelectedCount();
    });
  });

  document.querySelectorAll('.delete-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const id = Number(e.target.dataset.id);
      await fetch(`/api/leads/${id}`, { method: 'DELETE' });
      selectedIds.delete(id);
      updateSelectedCount();
      refreshAll();
    });
  });
}

async function fetchHistory() {
  const res = await fetch('/api/history');
  const rows = await res.json();
  const tbody = document.getElementById('historyTableBody');

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="px-3 py-6 text-center text-slate-400">No outreach history yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((row) => {
    const color = row.status === 'Sent' ? 'green' : row.status === 'Dry-Run' ? 'blue' : row.status === 'Skipped' ? 'yellow' : 'red';
    return `
      <tr>
        <td class="px-3 py-2">
          <div class="font-medium text-slate-800">${escapeHtml(row.company_name)}</div>
          <div class="text-slate-500">${escapeHtml(row.recipient_email)}</div>
          ${row.error_message ? `<div class="text-rose-600">${escapeHtml(row.error_message)}</div>` : ''}
        </td>
        <td class="px-3 py-2 text-slate-600">${escapeHtml(row.attachment_name || 'None')}</td>
        <td class="px-3 py-2">${badge(row.status, color)}</td>
        <td class="px-3 py-2 text-slate-500">${escapeHtml(row.sent_at)}</td>
      </tr>
    `;
  }).join('');
}

async function refreshAll() {
  await Promise.all([fetchStats(), fetchLeads(), fetchHistory()]);
}

// Event Listeners
document.getElementById('btnSeedDemo').addEventListener('click', async () => {
  showBanner('Loading sample dataset...', 'info');
  const res = await fetch('/api/seed-demo', { method: 'POST' });
  const data = await res.json();
  showBanner(data.message || data.error, res.ok ? 'success' : 'error');
  refreshAll();
});

document.getElementById('btnReset').addEventListener('click', async () => {
  if (!confirm('Clear all leads and email history?')) return;
  const res = await fetch('/api/reset-demo', { method: 'POST' });
  const data = await res.json();
  selectedIds.clear();
  updateSelectedCount();
  showBanner(data.message, 'info');
  refreshAll();
});

document.getElementById('discoverForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  showBanner('Searching Google Maps & scraping websites for buyer emails (this may take 15–30 seconds)...', 'info');
  const payload = {
    product: document.getElementById('inputProduct').value,
    country: document.getElementById('inputCountry').value,
    state: document.getElementById('inputState').value,
    city: document.getElementById('inputCity').value,
    limit: 10
  };
  const res = await fetch('/api/discover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  showBanner(data.message || data.error, res.ok ? 'success' : 'error');
  refreshAll();
});

document.getElementById('csvForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fileInput = document.getElementById('csvFile');
  if (!fileInput.files.length) return;
  const formData = new FormData();
  formData.append('file', fileInput.files[0]);

  showBanner('Importing CSV leads...', 'info');
  const res = await fetch('/api/upload-csv', { method: 'POST', body: formData });
  const data = await res.json();
  showBanner(data.message || data.error, res.ok ? 'success' : 'error');
  fileInput.value = '';
  refreshAll();
});

document.getElementById('btnValidate').addEventListener('click', async () => {
  showBanner('Validating email formats and DNS MX records...', 'info');
  const res = await fetch('/api/leads/validate', { method: 'POST' });
  const data = await res.json();
  showBanner(data.message || data.error, res.ok ? 'success' : 'error');
  refreshAll();
});

document.getElementById('btnClassify').addEventListener('click', async () => {
  showBanner('Classifying leads with Gemini AI...', 'info');
  const res = await fetch('/api/leads/classify', { method: 'POST' });
  const data = await res.json();
  showBanner(data.message || data.error, res.ok ? 'success' : 'error');
  refreshAll();
});

document.getElementById('btnSelectB2b').addEventListener('click', () => {
  selectedIds.clear();
  allLeads.forEach((lead) => {
    if (lead.email_status === 'Valid' && lead.ai_classification === 'B2B_BUYER' && lead.outreach_status !== 'Sent') {
      selectedIds.add(lead.id);
    }
  });
  updateSelectedCount();
  renderLeads();
  showBanner(`Selected ${selectedIds.size} valid B2B buyer(s) ready for outreach.`, 'info');
});

document.getElementById('selectAllCheckbox').addEventListener('change', (e) => {
  if (e.target.checked) {
    allLeads.forEach((l) => selectedIds.add(l.id));
  } else {
    selectedIds.clear();
  }
  updateSelectedCount();
  renderLeads();
});

['filterSearch', 'filterEmailStatus', 'filterAi', 'filterOutreach'].forEach((id) => {
  document.getElementById(id).addEventListener('input', fetchLeads);
  document.getElementById(id).addEventListener('change', fetchLeads);
});

document.getElementById('outreachForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (selectedIds.size === 0) {
    showBanner('Please select at least one lead from the table first.', 'error');
    return;
  }

  const dryRun = document.getElementById('dryRunToggle').checked;
  const formData = new FormData();
  formData.append('leadIds', JSON.stringify(Array.from(selectedIds)));
  formData.append('subject', document.getElementById('emailSubject').value);
  formData.append('body', document.getElementById('emailBody').value);
  formData.append('dryRun', String(dryRun));

  const fileInput = document.getElementById('emailAttachment');
  if (fileInput.files.length > 0) {
    formData.append('attachment', fileInput.files[0]);
  }

  showBanner(dryRun ? 'Running outreach Dry-Run preview...' : 'Sending personalized emails via Gmail...', 'info');
  const res = await fetch('/api/outreach/send', { method: 'POST', body: formData });
  const data = await res.json();
  showBanner(data.message || data.error, res.ok ? 'success' : 'error');
  refreshAll();
});

// Initial load
refreshAll();