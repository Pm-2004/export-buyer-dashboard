let allLeads = [];
let selectedIds = new Set();
let pipelineChart = null;
let mixChart = null;
let activeDrawerLead = null;
let currentPage = 1;
let totalPages = 1;
let pageSize = 50;
const kpiState = { total: 0, valid: 0, b2b: 0, dupes: 0, sent: 0 };

const VIEW_META = {
  overview: {
    title: 'Trade Overview',
    subtitle: 'Track buyer sourcing, domain checks, B2B qualification, and catalog outreach.'
  },
  prospecting: {
    title: 'Find Overseas Buyers',
    subtitle: 'Search regional showrooms via Google Maps, import CSV sheets, or log direct contacts.'
  },
  ledger: {
    title: 'Buyer Ledger',
    subtitle: 'Verify email servers, qualify B2B buyers, and select prospects for outreach.'
  },
  outreach: {
    title: 'Outreach Desk',
    subtitle: 'Personalize your wholesale intro, attach a product presentation PDF, and review dispatch logs.'
  }
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(message, type = 'info') {
  const stack = document.getElementById('toastStack');
  const styles = {
    info: 'bg-[#26211C] text-[#F5F1E8] border-white/15',
    success: 'bg-teal-700 text-white border-teal-500/40',
    error: 'bg-rose-800 text-white border-rose-500/40'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto rounded-xl px-4 py-3 text-xs font-medium shadow-2xl border transition-all duration-300 translate-y-2 opacity-0 ${styles[type] || styles.info}`;
  el.textContent = message;
  stack.appendChild(el);
  requestAnimationFrame(() => el.classList.remove('translate-y-2', 'opacity-0'));
  setTimeout(() => {
    el.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => el.remove(), 300);
  }, 4200);
}

function setButtonLoading(btn, loading, loadingText) {
  if (!btn) return;
  if (loading) {
    btn.dataset.origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('opacity-75', 'cursor-wait');
    btn.innerHTML = `<span class="spinner"></span><span>${escapeHtml(loadingText)}</span>`;
  } else {
    btn.disabled = false;
    btn.classList.remove('opacity-75', 'cursor-wait');
    if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
  }
}

function animateNumber(elId, fromVal, toVal) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (fromVal === toVal) {
    el.textContent = Number(toVal).toLocaleString();
    return;
  }
  const duration = 420;
  const start = performance.now();
  function frame(now) {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.round(fromVal + (toVal - fromVal) * eased).toLocaleString();
    if (progress < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function badge(text, tone) {
  const map = {
    teal: 'bg-teal-500/20 text-teal-300 border border-teal-400/25',
    crimson: 'bg-rose-500/20 text-rose-300 border border-rose-400/25',
    terracotta: 'bg-orange-500/20 text-orange-300 border border-orange-400/25',
    ochre: 'bg-amber-500/20 text-amber-300 border border-amber-400/25',
    stone: 'bg-white/10 text-[#C7BFB3] border border-white/10'
  };
  return `<span class="inline-block px-2 py-0.5 rounded-md text-[11px] font-medium ${map[tone] || map.stone}">${escapeHtml(text)}</span>`;
}

function switchView(viewName) {
  document.querySelectorAll('.view-panel').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach((n) => n.classList.remove('active'));
  const panel = document.getElementById(`view-${viewName}`);
  const nav = document.querySelector(`.nav-item[data-view="${viewName}"]`);
  if (panel) panel.classList.add('active');
  if (nav) nav.classList.add('active');
  const meta = VIEW_META[viewName] || VIEW_META.overview;
  document.getElementById('viewTitle').textContent = meta.title;
  document.getElementById('viewSubtitle').textContent = meta.subtitle;
  if (viewName === 'outreach') updateEmailPreview();
}

function updateSelectedCounts() {
  document.getElementById('selectedCount').textContent = selectedIds.size;
  document.getElementById('ledgerSelectedCount').textContent = selectedIds.size;
  updateEmailPreview();
}

function updateEmailPreview() {
  const subjectTpl = document.getElementById('emailSubject').value;
  const bodyTpl = document.getElementById('emailBody').value;
  const firstSelected = allLeads.find((l) => selectedIds.has(l.id)) || allLeads[0];

  const sampleLead = firstSelected || {
    company_name: 'Visual Comfort & Co.',
    product_category: 'Brass Lighting & Decor',
    email: 'support@visualcomfort.com'
  };

  const fill = (tpl) =>
    (tpl || '')
      .replace(/\{\{\s*company_name\s*\}\}/gi, sampleLead.company_name || 'Team')
      .replace(/\{\{\s*product\s*\}\}/gi, sampleLead.product_category || 'handcrafted home decor');

  document.getElementById('previewTo').textContent = firstSelected
    ? `${firstSelected.company_name} <${firstSelected.email || 'no email'}>`
    : `${sampleLead.email} (sample preview)`;
  document.getElementById('previewSubject').textContent = fill(subjectTpl);
  document.getElementById('previewBody').textContent = fill(bodyTpl);

  const fileInput = document.getElementById('emailAttachment');
  const wrap = document.getElementById('previewAttachWrap');
  if (fileInput.files.length > 0) {
    document.getElementById('previewAttachName').textContent = fileInput.files[0].name;
    wrap.classList.remove('hidden');
  } else {
    wrap.classList.add('hidden');
  }
}

async function fetchStats() {
  const res = await fetch('/api/stats');
  const s = await res.json();

  animateNumber('kpiTotal', kpiState.total, s.totalLeads);
  animateNumber('kpiValid', kpiState.valid, s.validEmails);
  animateNumber('kpiB2b', kpiState.b2b, s.b2bBuyers);
  animateNumber('kpiDupes', kpiState.dupes, s.duplicatesBlocked);
  animateNumber('kpiSent', kpiState.sent, s.emailsSent);

  kpiState.total = s.totalLeads;
  kpiState.valid = s.validEmails;
  kpiState.b2b = s.b2bBuyers;
  kpiState.dupes = s.duplicatesBlocked;
  kpiState.sent = s.emailsSent;

  const validPct = s.totalLeads ? Math.round((s.validEmails / s.totalLeads) * 100) : 0;
  const b2bPct = s.totalLeads ? Math.round((s.b2bBuyers / s.totalLeads) * 100) : 0;
  document.getElementById('kpiValidPct').textContent = s.totalLeads ? `${validPct}% MX verified` : 'DNS MX confirmed';
  document.getElementById('kpiB2bPct').textContent = s.totalLeads ? `${b2bPct}% trade accounts` : 'Showrooms & trade';

  document.getElementById('navLeadCount').textContent = Number(s.totalLeads).toLocaleString();
  document.getElementById('navSentCount').textContent = Number(s.emailsSent).toLocaleString();

  // Dark Bar Chart
  const barCtx = document.getElementById('pipelineChart').getContext('2d');
  const barValues = [s.totalLeads, s.validEmails, s.b2bBuyers, s.duplicatesBlocked, s.emailsSent];
  if (pipelineChart) {
    pipelineChart.data.datasets[0].data = barValues;
    pipelineChart.update();
  } else {
    pipelineChart = new Chart(barCtx, {
      type: 'bar',
      data: {
        labels: ['Logged', 'Verified Mail', 'Qualified B2B', 'Dupes Stopped', 'Pitches Sent'],
        datasets: [{
          data: barValues,
          backgroundColor: ['#38BDF8', '#2DD4BF', '#FB923C', '#FBBF24', '#4ADE80'],
          borderRadius: 8,
          barThickness: 36
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#A39B8F', font: { family: 'Plus Jakarta Sans', size: 11 } } },
          y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { precision: 0, color: '#8C8479' } }
        }
      }
    });
  }

  // Dark Doughnut Mix Chart
  const otherCount = Math.max(0, s.totalLeads - s.b2bBuyers - s.individualBuyers);
  const mixValues = [s.b2bBuyers, s.individualBuyers, otherCount];
  const mixCtx = document.getElementById('mixChart').getContext('2d');
  if (mixChart) {
    mixChart.data.datasets[0].data = mixValues;
    mixChart.update();
  } else {
    mixChart = new Chart(mixCtx, {
      type: 'doughnut',
      data: {
        labels: ['Trade B2B', 'Individual', 'Pending / Other'],
        datasets: [{
          data: mixValues,
          backgroundColor: ['#FB923C', '#FBBF24', '#3F3A34'],
          borderWidth: 2,
          borderColor: '#171411'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { boxWidth: 10, padding: 12, color: '#C7BFB3', font: { family: 'Plus Jakarta Sans', size: 11 } }
          }
        }
      }
    });
  }
}

async function fetchLeads() {
  const params = new URLSearchParams({
    search: document.getElementById('filterSearch').value,
    email_status: document.getElementById('filterEmailStatus').value,
    ai_classification: document.getElementById('filterAi').value,
    outreach_status: document.getElementById('filterOutreach').value,
    page: currentPage,
    limit: pageSize
  });
  const res = await fetch(`/api/leads?${params.toString()}`);
  const data = await res.json();
  allLeads = data.leads || [];
  totalPages = data.totalPages || 1;
  currentPage = Math.min(currentPage, totalPages);

  const start = data.totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const end = Math.min(currentPage * pageSize, data.totalCount);
  document.getElementById('paginationInfo').textContent =
    `Showing ${start.toLocaleString()}–${end.toLocaleString()} of ${(data.totalCount || 0).toLocaleString()} buyers`;
  document.getElementById('pageNumberLabel').textContent = `Page ${currentPage.toLocaleString()} / ${totalPages.toLocaleString()}`;
  document.getElementById('btnPrevPage').disabled = currentPage <= 1;
  document.getElementById('btnNextPage').disabled = currentPage >= totalPages;

  renderLeads();
  updateEmailPreview();
}

function renderLeads() {
  const tbody = document.getElementById('leadsTableBody');
  if (allLeads.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-10 text-center text-[#8C8479]">No buyers match this view yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = allLeads.map((lead, idx) => {
    const emailTone = lead.email_status === 'Valid' ? 'teal' : lead.email_status === 'Invalid' ? 'crimson' : 'ochre';
    const aiLabel = lead.ai_classification === 'B2B_BUYER' ? 'Trade B2B' : lead.ai_classification === 'INDIVIDUAL' ? 'Individual' : lead.ai_classification === 'IRRELEVANT' ? 'Not a Fit' : 'Unqualified';
    const aiTone = lead.ai_classification === 'B2B_BUYER' ? 'terracotta' : lead.ai_classification === 'INDIVIDUAL' ? 'ochre' : lead.ai_classification === 'IRRELEVANT' ? 'crimson' : 'stone';
    const outTone = lead.outreach_status === 'Sent' ? 'teal' : lead.outreach_status === 'Failed' ? 'crimson' : 'stone';

    return `
      <tr class="row-enter hover:bg-white/5 cursor-pointer transition" style="animation-delay:${Math.min(idx * 15, 180)}ms" data-row-id="${lead.id}">
        <td class="px-3 py-3" onclick="event.stopPropagation()">
          <input type="checkbox" class="lead-checkbox accent-[#F59E0B]" data-id="${lead.id}" ${selectedIds.has(lead.id) ? 'checked' : ''} />
        </td>
        <td class="px-3 py-3">
          <div class="font-semibold text-[#F5F1E8]">${escapeHtml(lead.company_name)}</div>
          <div class="text-[11px] text-[#8C8479] mt-0.5">${escapeHtml(lead.source)}${lead.contact_name ? ` · ${escapeHtml(lead.contact_name)}` : ''}</div>
        </td>
        <td class="px-3 py-3">
          <div class="font-mono-code text-[11px] text-[#E7E2D8]">${escapeHtml(lead.email || '—')}</div>
          <div class="font-mono-code text-[11px] text-[#8C8479] mt-0.5">${escapeHtml(lead.phone || '')}</div>
        </td>
        <td class="px-3 py-3">
          <div class="text-[#E7E2D8]">${escapeHtml(lead.location || '—')}</div>
          <div class="text-[11px] text-[#8C8479] mt-0.5">${escapeHtml(lead.product_category || '')}</div>
        </td>
        <td class="px-3 py-3">${badge(lead.email_status, emailTone)}</td>
        <td class="px-3 py-3">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${badge(aiLabel, aiTone)}
            ${lead.buyer_type ? `<span class="text-[11px] text-[#A39B8F]">${escapeHtml(lead.buyer_type)}</span>` : ''}
          </div>
          ${lead.ai_reason ? `<div class="text-[11px] text-[#8C8479] mt-1 max-w-[220px] truncate" title="${escapeHtml(lead.ai_reason)}">${escapeHtml(lead.ai_reason)}</div>` : ''}
        </td>
        <td class="px-3 py-3">${badge(lead.outreach_status, outTone)}</td>
      </tr>
    `;
  }).join('');

  document.querySelectorAll('.lead-checkbox').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const id = Number(e.target.dataset.id);
      if (e.target.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      updateSelectedCounts();
    });
  });

  document.querySelectorAll('tr[data-row-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const lead = allLeads.find((l) => l.id === Number(row.dataset.rowId));
      if (lead) openDrawer(lead);
    });
  });
}

function openDrawer(lead) {
  activeDrawerLead = lead;
  document.getElementById('drawerSource').textContent = `${lead.source || 'Direct'} · ${lead.product_category || 'Home Decor'}`;
  document.getElementById('drawerCompany').textContent = lead.company_name;
  document.getElementById('drawerLocation').textContent = lead.location || 'Location not listed';
  document.getElementById('drawerEmail').textContent = lead.email || 'Not available';
  document.getElementById('drawerPhone').textContent = lead.phone || 'Not available';
  document.getElementById('drawerContact').textContent = lead.contact_name || 'General Buying Desk';

  const webEl = document.getElementById('drawerWebsite');
  if (lead.website) {
    webEl.textContent = lead.website;
    webEl.href = lead.website.startsWith('http') ? lead.website : `https://${lead.website}`;
    webEl.classList.remove('hidden');
  } else {
    webEl.classList.add('hidden');
  }

  const emailTone = lead.email_status === 'Valid' ? 'teal' : lead.email_status === 'Invalid' ? 'crimson' : 'ochre';
  const aiTone = lead.ai_classification === 'B2B_BUYER' ? 'terracotta' : 'stone';
  document.getElementById('drawerBadges').innerHTML =
    badge(`Mail: ${lead.email_status}`, emailTone) +
    badge(lead.buyer_type || lead.ai_classification, aiTone) +
    badge(`Outreach: ${lead.outreach_status}`, 'stone');

  document.getElementById('drawerReason').textContent =
    lead.ai_reason || 'Run "Qualify B2B Leads" to generate a trade fit assessment for this account.';

  document.getElementById('buyerDrawer').classList.add('open');
}

function closeDrawer() {
  document.getElementById('buyerDrawer').classList.remove('open');
}

async function fetchHistory() {
  const res = await fetch('/api/history');
  const rows = await res.json();
  const tbody = document.getElementById('historyTableBody');

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-4 py-8 text-center text-[#8C8479]">No outreach logged yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((row) => {
    const tone = row.status === 'Sent' ? 'teal' : row.status === 'Dry-Run' ? 'terracotta' : row.status === 'Skipped' ? 'ochre' : 'crimson';
    return `
      <tr>
        <td class="px-3 py-2.5">
          <div class="font-medium text-[#F5F1E8]">${escapeHtml(row.company_name)}</div>
          <div class="font-mono-code text-[11px] text-[#8C8479]">${escapeHtml(row.recipient_email)}</div>
          ${row.error_message ? `<div class="text-[11px] text-rose-400 mt-0.5">${escapeHtml(row.error_message)}</div>` : ''}
        </td>
        <td class="px-3 py-2.5 text-[#D6CFC5] max-w-xs truncate">${escapeHtml(row.subject)}</td>
        <td class="px-3 py-2.5 font-mono-code text-[11px] text-[#A39B8F]">${escapeHtml(row.attachment_name || '—')}</td>
        <td class="px-3 py-2.5">${badge(row.status, tone)}</td>
        <td class="px-3 py-2.5 font-mono-code text-[11px] text-[#8C8479]">${escapeHtml(row.sent_at)}</td>
      </tr>
    `;
  }).join('');
}

async function refreshAll() {
  await Promise.all([fetchStats(), fetchLeads(), fetchHistory()]);
}

// Guided 1-Click Live Demo
function markDemoStep(stepNum, state) {
  const el = document.getElementById(`step-${stepNum}`);
  if (!el) return;
  if (state === 'active') {
    el.className = 'bg-[#F59E0B] text-[#14110E] font-semibold rounded-lg px-3 py-2 transition';
  } else if (state === 'done') {
    el.className = 'bg-teal-500/90 text-[#0B1412] font-semibold rounded-lg px-3 py-2 transition';
  } else {
    el.className = 'bg-black/35 rounded-lg px-3 py-2 text-amber-100/80 transition';
  }
}

document.getElementById('btnRunGuidedDemo').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const bar = document.getElementById('demoStepBar');
  bar.classList.remove('hidden');
  [1, 2, 3, 4].forEach((n) => markDemoStep(n, 'idle'));
  setButtonLoading(btn, true, 'Running Live Pipeline...');

  try {
    markDemoStep(1, 'active');
    await fetch('/api/seed-demo', { method: 'POST' });
    await refreshAll();
    markDemoStep(1, 'done');

    markDemoStep(2, 'active');
    await fetch('/api/leads/validate', { method: 'POST' });
    await refreshAll();
    markDemoStep(2, 'done');

    markDemoStep(3, 'active');
    const cRes = await fetch('/api/leads/classify', { method: 'POST' });
    const cData = await cRes.json();
    await refreshAll();
    markDemoStep(3, 'done');

    markDemoStep(4, 'active');
    selectedIds.clear();
    allLeads.forEach((l) => {
      if (l.email_status === 'Valid' && l.ai_classification === 'B2B_BUYER' && l.outreach_status !== 'Sent') {
        selectedIds.add(l.id);
      }
    });
    updateSelectedCounts();
    renderLeads();
    markDemoStep(4, 'done');

    toast(cRes.ok ? `Demo ready! ${selectedIds.size} verified B2B buyers queued on page 1.` : (cData.error || 'Demo finished with warnings.'), cRes.ok ? 'success' : 'error');
  } finally {
    setButtonLoading(btn, false);
  }
});

// Navigation bindings
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});
document.querySelectorAll('[data-goto]').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.goto));
});
document.getElementById('btnQuickLedger').addEventListener('click', () => switchView('ledger'));
document.getElementById('btnGoOutreachFromLedger').addEventListener('click', () => switchView('outreach'));

// Preset niche cards
document.querySelectorAll('.preset-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.preset-card').forEach((c) => c.classList.remove('selected'));
    card.classList.add('selected');
    document.getElementById('inputProduct').value = card.dataset.p;
    document.getElementById('inputCountry').value = card.dataset.c;
    document.getElementById('inputState').value = card.dataset.s;
    document.getElementById('inputCity').value = card.dataset.city;
    toast(`Selected ${card.dataset.p} in ${card.dataset.city}, ${card.dataset.s}`, 'info');
  });
});

// Drag & Drop CSV
const csvDropzone = document.getElementById('csvDropzone');
const csvInput = document.getElementById('csvFile');
csvInput.addEventListener('change', () => {
  if (csvInput.files.length) document.getElementById('csvLabel').textContent = `Ready: ${csvInput.files[0].name}`;
});
['dragenter', 'dragover'].forEach((evt) => {
  csvDropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    csvDropzone.classList.add('dragover');
  });
});
['dragleave', 'drop'].forEach((evt) => {
  csvDropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    csvDropzone.classList.remove('dragover');
  });
});
csvDropzone.addEventListener('drop', (e) => {
  if (e.dataTransfer.files.length) {
    csvInput.files = e.dataTransfer.files;
    document.getElementById('csvLabel').textContent = `Ready: ${e.dataTransfer.files[0].name}`;
  }
});

// Actions
document.getElementById('btnSeedDemo').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  setButtonLoading(btn, true, 'Loading 50k...');
  try {
    const res = await fetch('/api/seed-demo', { method: 'POST' });
    const data = await res.json();
    toast(data.message || data.error, res.ok ? 'success' : 'error');
    currentPage = 1;
    await refreshAll();
  } finally {
    setButtonLoading(btn, false);
  }
});

document.getElementById('btnResetSide').addEventListener('click', async () => {
  if (!confirm('Clear all buyer records and outreach logs?')) return;
  const res = await fetch('/api/reset-demo', { method: 'POST' });
  const data = await res.json();
  selectedIds.clear();
  currentPage = 1;
  updateSelectedCounts();
  document.getElementById('demoStepBar').classList.add('hidden');
  toast(data.message, 'info');
  refreshAll();
});

document.getElementById('discoverForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btnDiscover');
  setButtonLoading(btn, true, 'Searching Maps & Websites...');
  try {
    const res = await fetch('/api/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product: document.getElementById('inputProduct').value,
        country: document.getElementById('inputCountry').value,
        state: document.getElementById('inputState').value,
        city: document.getElementById('inputCity').value,
        limit: 10
      })
    });
    const data = await res.json();
    toast(data.message || data.error, res.ok ? 'success' : 'error');
    currentPage = 1;
    await refreshAll();
    if (res.ok) switchView('ledger');
  } finally {
    setButtonLoading(btn, false);
  }
});

document.getElementById('csvForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!csvInput.files.length) return toast('Choose a CSV file first.', 'error');
  const btn = document.getElementById('btnImportCsv');
  setButtonLoading(btn, true, 'Importing...');
  try {
    const formData = new FormData();
    formData.append('file', csvInput.files[0]);
    const res = await fetch('/api/upload-csv', { method: 'POST', body: formData });
    const data = await res.json();
    toast(data.message || data.error, res.ok ? 'success' : 'error');
    csvInput.value = '';
    document.getElementById('csvLabel').textContent = 'Drop a .csv file here, or click to browse';
    currentPage = 1;
    await refreshAll();
    if (res.ok) switchView('ledger');
  } finally {
    setButtonLoading(btn, false);
  }
});

document.getElementById('manualForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await fetch('/api/leads/manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      company_name: document.getElementById('mCompany').value,
      contact_name: document.getElementById('mContact').value,
      email: document.getElementById('mEmail').value,
      phone: document.getElementById('mPhone').value,
      website: document.getElementById('mWebsite').value,
      location: document.getElementById('mLocation').value,
      product_category: document.getElementById('mProduct').value
    })
  });
  const data = await res.json();
  toast(data.message || data.error, res.ok ? 'success' : 'error');
  if (res.ok) {
    e.target.reset();
    currentPage = 1;
    refreshAll();
  }
});

document.getElementById('btnValidate').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  setButtonLoading(btn, true, 'Checking MX...');
  try {
    const res = await fetch('/api/leads/validate', { method: 'POST' });
    const data = await res.json();
    toast(data.message || data.error, res.ok ? 'success' : 'error');
    await refreshAll();
  } finally {
    setButtonLoading(btn, false);
  }
});

document.getElementById('btnClassify').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  setButtonLoading(btn, true, 'Qualifying...');
  try {
    const res = await fetch('/api/leads/classify', { method: 'POST' });
    const data = await res.json();
    toast(data.message || data.error, res.ok ? 'success' : 'error');
    await refreshAll();
  } finally {
    setButtonLoading(btn, false);
  }
});

document.getElementById('btnSelectB2b').addEventListener('click', () => {
  selectedIds.clear();
  allLeads.forEach((lead) => {
    if (lead.email_status === 'Valid' && lead.ai_classification === 'B2B_BUYER' && lead.outreach_status !== 'Sent') {
      selectedIds.add(lead.id);
    }
  });
  updateSelectedCounts();
  renderLeads();
  toast(`Queued ${selectedIds.size} verified B2B buyer(s) from this page.`, 'info');
});

document.getElementById('selectAllCheckbox').addEventListener('change', (e) => {
  if (e.target.checked) allLeads.forEach((l) => selectedIds.add(l.id));
  else selectedIds.clear();
  updateSelectedCounts();
  renderLeads();
});

// Filters & Pagination
['filterSearch', 'filterEmailStatus', 'filterAi', 'filterOutreach'].forEach((id) => {
  document.getElementById(id).addEventListener('input', () => { currentPage = 1; fetchLeads(); });
  document.getElementById(id).addEventListener('change', () => { currentPage = 1; fetchLeads(); });
});

document.getElementById('pageSizeSelect').addEventListener('change', (e) => {
  pageSize = Number(e.target.value) || 50;
  currentPage = 1;
  fetchLeads();
});
document.getElementById('btnPrevPage').addEventListener('click', () => {
  if (currentPage > 1) { currentPage--; fetchLeads(); }
});
document.getElementById('btnNextPage').addEventListener('click', () => {
  if (currentPage < totalPages) { currentPage++; fetchLeads(); }
});

['emailSubject', 'emailBody', 'emailAttachment'].forEach((id) => {
  document.getElementById(id).addEventListener('input', updateEmailPreview);
  document.getElementById(id).addEventListener('change', updateEmailPreview);
});

document.getElementById('outreachForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (selectedIds.size === 0) {
    toast('Select at least one buyer in the Buyer Ledger first.', 'error');
    return;
  }
  const btn = document.getElementById('btnSendOutreach');
  const dryRun = document.getElementById('dryRunToggle').checked;
  setButtonLoading(btn, true, dryRun ? 'Running Preview...' : 'Sending via Gmail...');

  try {
    const formData = new FormData();
    formData.append('leadIds', JSON.stringify(Array.from(selectedIds)));
    formData.append('subject', document.getElementById('emailSubject').value);
    formData.append('body', document.getElementById('emailBody').value);
    formData.append('dryRun', String(dryRun));
    const fileInput = document.getElementById('emailAttachment');
    if (fileInput.files.length > 0) formData.append('attachment', fileInput.files[0]);

    const res = await fetch('/api/outreach/send', { method: 'POST', body: formData });
    const data = await res.json();
    toast(data.message || data.error, res.ok ? 'success' : 'error');
    await refreshAll();
  } finally {
    setButtonLoading(btn, false);
  }
});

// Drawer bindings
document.getElementById('btnCloseDrawer').addEventListener('click', closeDrawer);
document.getElementById('buyerDrawer').addEventListener('click', (e) => {
  if (e.target.id === 'buyerDrawer') closeDrawer();
});
document.getElementById('btnCopyEmail').addEventListener('click', () => {
  if (activeDrawerLead?.email) {
    navigator.clipboard.writeText(activeDrawerLead.email);
    toast('Email copied to clipboard.', 'info');
  }
});
document.getElementById('btnCopyPhone').addEventListener('click', () => {
  if (activeDrawerLead?.phone) {
    navigator.clipboard.writeText(activeDrawerLead.phone);
    toast('Phone copied to clipboard.', 'info');
  }
});
document.getElementById('btnDrawerQueue').addEventListener('click', () => {
  if (activeDrawerLead) {
    selectedIds.add(activeDrawerLead.id);
    updateSelectedCounts();
    renderLeads();
    closeDrawer();
    switchView('outreach');
  }
});
document.getElementById('btnDrawerDelete').addEventListener('click', async () => {
  if (!activeDrawerLead) return;
  await fetch(`/api/leads/${activeDrawerLead.id}`, { method: 'DELETE' });
  selectedIds.delete(activeDrawerLead.id);
  updateSelectedCounts();
  closeDrawer();
  toast('Buyer removed from ledger.', 'info');
  refreshAll();
});

refreshAll();
