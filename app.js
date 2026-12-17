const SESSION_KEY = 'shopee_ads_active_store_session';

const PERIOD_DEFS = [
  { key: 'p1', title: '[1] Sebelum Transisi', sub: '7 hari sebelum tgl perubahan' },
  { key: 'p2', title: '[2] Hari Transisi', sub: 'Hari perubahan setting' },
  { key: 'p3', title: '[3] Fase Learning', sub: '7 hari setelah transisi' },
  { key: 'p4', title: '[4] Setelah Learning', sub: '7 hari evaluasi performa' },
];

const METRIC_FIELDS = [
  { key: 'spend', label: 'Biaya Iklan (Rp)' },
  { key: 'omzet', label: 'Penjualan / Omzet (Rp)' },
  { key: 'roas', label: 'ROAS' },
  { key: 'clicks', label: 'Klik' },
  { key: 'orders', label: 'Pesanan / Konversi' },
];

let activeSession = null;
let storeState = createDefaultState();
let selectedProductId = null;
let screenshotPreviews = {};

function createDefaultState() {
  const p1 = { id: 'prod-1', name: 'Produk 1', date: '', oldRoas: '', newRoas: '', accel: 'Off', budgetBefore: '', budgetAfter: '' };
  return {
    products: [p1],
    metricsByProduct: {
      'prod-1': {
        p1: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
        p2: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
        p3: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
        p4: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
      },
    },
  };
}

function getLocalStorageKey() {
  return `shopee_ads_state_${activeSession?.username || 'guest'}`;
}

function setSyncStatus(text, isAlert = false) {
  const el = document.getElementById('syncBadge');
  if (!el) return;
  el.textContent = text;
  el.className = isAlert ? 'pill pill-pink' : 'pill pill-green';
}

function saveLocal() {
  if (!activeSession) return;
  localStorage.setItem(getLocalStorageKey(), JSON.stringify(storeState));
}

function loadLocal() {
  if (!activeSession) return null;
  try {
    const raw = localStorage.getItem(getLocalStorageKey());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function syncCloudLoad() {
  if (!activeSession) return;
  setSyncStatus('Memuat cloud...');
  try {
    const res = await fetch('/.netlify/functions/state', {
      method: 'GET',
      headers: { 'X-Store-Username': activeSession.username },
    });
    if (!res.ok) throw new Error('Gagal load cloud');
    const json = await res.json();
    if (json.data && Array.isArray(json.data.products) && json.data.products.length > 0) {
      storeState = {
        products: json.data.products,
        metricsByProduct: json.data.metricsByProduct || {},
      };
      saveLocal();
    }
    setSyncStatus('Cloud tersinkron');
  } catch {
    setSyncStatus('Mode lokal', true);
  }
}

async function syncCloudSave() {
  if (!activeSession) return;
  saveLocal();
  setSyncStatus('Menyimpan...');
  try {
    const res = await fetch('/.netlify/functions/state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Store-Username': activeSession.username,
      },
      body: JSON.stringify(storeState),
    });
    if (!res.ok) throw new Error('Gagal simpan cloud');
    setSyncStatus('Tersimpan cloud');
  } catch {
    setSyncStatus('Tersimpan lokal', true);
  }
}

function ensureProductMetrics(prodId) {
  if (!storeState.metricsByProduct) storeState.metricsByProduct = {};
  if (!storeState.metricsByProduct[prodId]) {
    storeState.metricsByProduct[prodId] = {
      p1: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
      p2: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
      p3: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
      p4: { spend: '', omzet: '', roas: '', clicks: '', orders: '' },
    };
  }
  return storeState.metricsByProduct[prodId];
}

function renderAll() {
  if (!storeState.products || storeState.products.length === 0) {
    storeState = createDefaultState();
  }
  if (!selectedProductId || !storeState.products.some((p) => p.id === selectedProductId)) {
    selectedProductId = storeState.products[0].id;
  }
  renderProductsTable();
  renderProductSelector();
  renderPeriodsGrid();
  renderDiagnosis();
}

function renderProductsTable() {
  const tbody = document.getElementById('productTableBody');
  tbody.innerHTML = '';

  storeState.products.forEach((prod, idx) => {
    ensureProductMetrics(prod.id);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="text" class="table-input" data-idx="${idx}" data-field="name" value="${escapeAttr(prod.name)}" /></td>
      <td><input type="date" class="table-input" data-idx="${idx}" data-field="date" value="${escapeAttr(prod.date)}" /></td>
      <td><input type="text" class="table-input" data-idx="${idx}" data-field="oldRoas" placeholder="cth: 4.5" value="${escapeAttr(prod.oldRoas)}" /></td>
      <td><input type="text" class="table-input" data-idx="${idx}" data-field="newRoas" placeholder="cth: 6.0" value="${escapeAttr(prod.newRoas)}" /></td>
      <td>
        <select class="table-input" data-idx="${idx}" data-field="accel">
          <option value="Off" ${prod.accel === 'Off' ? 'selected' : ''}>Off</option>
          <option value="On" ${prod.accel === 'On' ? 'selected' : ''}>On</option>
        </select>
      </td>
      <td><input type="text" class="table-input" data-idx="${idx}" data-field="budgetBefore" placeholder="cth: 100000" value="${escapeAttr(prod.budgetBefore)}" /></td>
      <td><input type="text" class="table-input" data-idx="${idx}" data-field="budgetAfter" placeholder="cth: 200000" value="${escapeAttr(prod.budgetAfter)}" /></td>
      <td><button type="button" class="btn-danger btn-del-prod" data-idx="${idx}">Hapus</button></td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.table-input').forEach((el) => {
    el.addEventListener('input', (e) => {
      const idx = Number(e.target.dataset.idx);
      const field = e.target.dataset.field;
      storeState.products[idx][field] = e.target.value;
      saveLocal();
      if (field === 'name') {
        renderProductSelector();
        renderDiagnosis();
      }
    });
  });

  tbody.querySelectorAll('.btn-del-prod').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const idx = Number(e.target.dataset.idx);
      const removed = storeState.products[idx];
      storeState.products.splice(idx, 1);
      if (removed) delete storeState.metricsByProduct[removed.id];
      renderAll();
      saveLocal();
    });
  });
}

function renderProductSelector() {
  const select = document.getElementById('selectedProductSelect');
  select.innerHTML = '';
  storeState.products.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name || '(Produk tanpa nama)';
    if (p.id === selectedProductId) opt.selected = true;
    select.appendChild(opt);
  });
}

function renderPeriodsGrid() {
  const grid = document.getElementById('periodsGrid');
  grid.innerHTML = '';
  const prodMetrics = ensureProductMetrics(selectedProductId);

  PERIOD_DEFS.forEach((pDef) => {
    const mData = prodMetrics[pDef.key] || {};
    const card = document.createElement('div');
    card.className = 'period-card';

    const previewSrc = screenshotPreviews[pDef.key] || '';
    const metricsHtml = METRIC_FIELDS.map(
      (f) => `
      <div class="period-field">
        <label>${f.label}</label>
        <input type="text" class="period-input" data-period="${pDef.key}" data-metric="${f.key}" value="${escapeAttr(mData[f.key] || '')}" />
      </div>`
    ).join('');

    card.innerHTML = `
      <div>
        <h3 class="period-title">${pDef.title}</h3>
        <p class="period-sub">${pDef.sub}</p>
      </div>
      <div class="period-field">
        <label>Screenshot</label>
        <input type="file" accept="image/*" class="period-file" data-period="${pDef.key}" />
      </div>
      ${previewSrc ? `<img src="${previewSrc}" alt="Preview ${pDef.title}" class="period-preview" />` : ''}
      ${metricsHtml}
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll('.period-file').forEach((input) => {
    input.addEventListener('change', (e) => {
      const pKey = e.target.dataset.period;
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        screenshotPreviews[pKey] = String(reader.result || '');
        renderPeriodsGrid();
      };
      reader.readAsDataURL(file);
    });
  });

  grid.querySelectorAll('.period-input').forEach((input) => {
    input.addEventListener('input', (e) => {
      const pKey = e.target.dataset.period;
      const mKey = e.target.dataset.metric;
      storeState.metricsByProduct[selectedProductId][pKey][mKey] = e.target.value;
      saveLocal();
      renderDiagnosis();
    });
  });
}

function renderDiagnosis() {
  const container = document.getElementById('diagnosisList');
  if (!container) return;
  container.innerHTML = '';

  storeState.products.forEach((prod) => {
    const m = ensureProductMetrics(prod.id);
    const p1Roas = parseFloat(m.p1?.roas) || 0;
    const p4Roas = parseFloat(m.p4?.roas) || 0;
    const p1Spend = parseFloat(m.p1?.spend) || 0;
    const p4Spend = parseFloat(m.p4?.spend) || 0;

    let note = 'Data periode belum lengkap untuk diagnosa.';
    if (p1Roas > 0 && p4Roas > 0) {
      if (p4Roas >= p1Roas && p4Spend >= p1Spend) {
        note = 'Performa positif: ROAS terjaga/naik saat spend stabil atau meningkat.';
      } else if (p4Roas < p1Roas * 0.85) {
        note = 'Perlu evaluasi: ROAS turun cukup signifikan setelah fase learning; cek target/modal/kompetisi.';
      } else {
        note = 'Stabil: ROAS relatif seimbang dibanding sebelum transisi.';
      }
    }

    const div = document.createElement('div');
    div.className = 'diag-item';
    div.innerHTML = `
      <strong>${escapeHtml(prod.name || 'Produk')}</strong>
      <div class="muted">ROAS Before: ${p1Roas || '-'} &rarr; ROAS After: ${p4Roas || '-'}</div>
      <p style="margin:6px 0 0;font-size:13px;">${note}</p>
    `;
    container.appendChild(div);
  });
}

function fileInputToPayload(periodKey) {
  const input = document.querySelector(`.period-file[data-period="${periodKey}"]`);
  const file = input && input.files && input.files[0];
  if (!file) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
      resolve({
        period: periodKey,
        fileName: file.name,
        mediaType: file.type || 'image/png',
        base64,
      });
    };
    reader.onerror = () => reject(new Error(`Gagal membaca ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function handleGenerateAllScreenshots() {
  const statusEl = document.getElementById('ocrStatus');
  const btnEl = document.getElementById('btnGenerateAll');
  const payloads = [];

  for (const p of PERIOD_DEFS) {
    const item = await fileInputToPayload(p.key);
    if (item) payloads.push(item);
  }

  if (payloads.length === 0) {
    statusEl.textContent = 'Pilih minimal 1 file screenshot pada periode 1-4 terlebih dahulu.';
    return;
  }

  try {
    btnEl.disabled = true;
    statusEl.textContent = `Membaca ${payloads.length} screenshot sekaligus...`;

    const res = await fetch('/.netlify/functions/read-screenshots', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Store-Username': activeSession.username,
      },
      body: JSON.stringify({ screenshots: payloads }),
    });

    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Gagal membaca screenshot');

    const extracted = json.results || {};
    const prodMetrics = ensureProductMetrics(selectedProductId);

    Object.entries(extracted).forEach(([pKey, vals]) => {
      if (!prodMetrics[pKey] || !vals || typeof vals !== 'object') return;
      METRIC_FIELDS.forEach((f) => {
        if (vals[f.key] !== undefined && vals[f.key] !== null && vals[f.key] !== '') {
          prodMetrics[pKey][f.key] = String(vals[f.key]);
        }
      });
    });

    saveLocal();
    renderPeriodsGrid();
    renderDiagnosis();
    statusEl.textContent = 'Selesai membaca screenshot. Periksa kembali angka yang terisi lalu klik Simpan Data Toko.';
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  } finally {
    btnEl.disabled = false;
  }
}

function showDashboard(session) {
  activeSession = session;
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));

  document.getElementById('authView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');

  document.getElementById('activeStoreName').textContent = session.storeName || session.username;
  document.getElementById('activeStoreUser').textContent = `(@${session.username})`;

  const localData = loadLocal();
  if (localData && Array.isArray(localData.products) && localData.products.length > 0) {
    storeState = localData;
  } else {
    storeState = createDefaultState();
  }
  renderAll();
  syncCloudLoad().then(() => renderAll());
}

function showAuth() {
  activeSession = null;
  localStorage.removeItem(SESSION_KEY);
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('authView').classList.remove('hidden');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, '&#39;');
}

document.addEventListener('DOMContentLoaded', () => {
  const tabLogin = document.getElementById('tabLogin');
  const tabRegister = document.getElementById('tabRegister');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const authStatus = document.getElementById('authStatus');

  tabLogin.addEventListener('click', () => {
    tabLogin.classList.add('active');
    tabRegister.classList.remove('active');
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
    authStatus.textContent = '';
  });

  tabRegister.addEventListener('click', () => {
    tabRegister.classList.add('active');
    tabLogin.classList.remove('active');
    registerForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
    authStatus.textContent = '';
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authStatus.textContent = 'Memeriksa akun toko...';
    try {
      const username = document.getElementById('loginUsername').value.trim();
      const password = document.getElementById('loginPassword').value;
      const res = await fetch('/.netlify/functions/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', username, password }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Login gagal');
      authStatus.textContent = '';
      showDashboard({ username: json.username, storeName: json.storeName });
    } catch (err) {
      authStatus.textContent = err.message;
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authStatus.textContent = 'Mendaftarkan toko baru...';
    try {
      const storeName = document.getElementById('regStoreName').value.trim();
      const username = document.getElementById('regUsername').value.trim();
      const password = document.getElementById('regPassword').value;
      const res = await fetch('/.netlify/functions/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'register', storeName, username, password }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Pendaftaran gagal');
      authStatus.textContent = '';
      showDashboard({ username: json.username, storeName: json.storeName });
    } catch (err) {
      authStatus.textContent = err.message;
    }
  });

  document.getElementById('btnLogout').addEventListener('click', showAuth);

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
    });
  });

  document.getElementById('btnAddProduct').addEventListener('click', () => {
    const id = `prod-${Date.now()}`;
    storeState.products.push({
      id,
      name: `Produk ${storeState.products.length + 1}`,
      date: '',
      oldRoas: '',
      newRoas: '',
      accel: 'Off',
      budgetBefore: '',
      budgetAfter: '',
    });
    selectedProductId = id;
    renderAll();
    saveLocal();
  });

  document.getElementById('selectedProductSelect').addEventListener('change', (e) => {
    selectedProductId = e.target.value;
    renderPeriodsGrid();
  });

  document.getElementById('btnGenerateAll').addEventListener('click', handleGenerateAllScreenshots);

  document.getElementById('btnSaveAll').addEventListener('click', async () => {
    const fb = document.getElementById('saveFeedback');
    fb.textContent = 'Menyimpan data toko...';
    await syncCloudSave();
    fb.textContent = 'Data toko tersimpan.';
  });

  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const st = document.getElementById('changePassStatus');
    st.textContent = 'Memperbarui password...';
    try {
      const oldPassword = document.getElementById('oldPassword').value;
      const newPassword = document.getElementById('newPassword').value;
      const res = await fetch('/.netlify/functions/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'change_password',
          username: activeSession.username,
          oldPassword,
          newPassword,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal ubah password');
      document.getElementById('changePasswordForm').reset();
      st.textContent = json.message || 'Password berhasil diperbarui.';
    } catch (err) {
      st.textContent = err.message;
    }
  });

  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (saved && saved.username) {
      showDashboard(saved);
    }
  } catch {
    showAuth();
  }
});
