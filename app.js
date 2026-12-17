(() => {
  "use strict";

  const STORAGE_KEY = "shopee_ads_tracker_state_v1";
  const PASSCODE_KEY = "shopee_ads_tracker_passcode";
  const THEME_KEY = "shopee_ads_tracker_theme";
  const SCHEMA_VERSION = 1;

  const HEALTH_ASPECTS = [
    "Kondisi stok",
    "Harga produk",
    "Tampilan produk",
    "Promo berjalan",
    "Kesehatan toko",
    "Performa chat",
    "Livestream",
    "Upload Shopee Video",
    "Aktivitas AMS"
  ];

  const PERIOD_META = [
    { key: "before", label: "[1] Sebelum transisi (7 hari sebelum tgl perubahan)" },
    { key: "transition", label: "[2] Hari transisi (1 hari)" },
    { key: "learning", label: "[3] Fase learning (7 hari setelah transisi)" },
    { key: "after", label: "[4] Setelah fase learning (7 hari evaluasi)" }
  ];

  const DEFAULT_SETTINGS = {
    learningMinDays: 7,
    learningMaxDays: 14,
    stableRoasTolerancePct: 20,
    afterEvalDays: 7,
    salesIncreaseTargetPct: 10,
    roasDropTolerancePct: 15,
    accelerationDropPct: 30
  };

  function emptyPeriod() {
    return { startDate: "", endDate: "", biaya: "", dilihat: "", klik: "", terjual: "", penjualan: "" };
  }

  function createEmptyProduct(name = "Produk Baru") {
    const id = "p_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    const health = {};
    HEALTH_ASPECTS.forEach((a) => { health[a] = { status: "Belum dicek", note: "" }; });
    return {
      id,
      name,
      changeDate: "",
      roasOld: "",
      roasNew: "",
      acceleration: false,
      budgetBeforeMode: "unlimited",
      budgetBeforeValue: "",
      budgetAfterMode: "unlimited",
      budgetAfterValue: "",
      periods: {
        before: emptyPeriod(),
        transition: emptyPeriod(),
        learning: emptyPeriod(),
        after: emptyPeriod()
      },
      health,
      diagnosisValidations: {},
      archived: false,
      archivedConclusion: "",
      archivedAt: ""
    };
  }

  function createDefaultState() {
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      settings: { ...DEFAULT_SETTINGS },
      products: [],
      otherLogs: []
    };
  }

  function migrateState(raw) {
    if (!raw || typeof raw !== "object") return createDefaultState();
    const s = { ...createDefaultState(), ...raw };
    s.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
    s.products = Array.isArray(raw.products) ? raw.products.map((p) => {
      const base = createEmptyProduct(p.name || "Produk");
      const merged = { ...base, ...p };
      merged.periods = {
        before: { ...emptyPeriod(), ...(p.periods?.before || {}) },
        transition: { ...emptyPeriod(), ...(p.periods?.transition || {}) },
        learning: { ...emptyPeriod(), ...(p.periods?.learning || {}) },
        after: { ...emptyPeriod(), ...(p.periods?.after || {}) }
      };
      merged.health = { ...base.health, ...(p.health || {}) };
      merged.diagnosisValidations = p.diagnosisValidations || {};
      return merged;
    }) : [];
    s.otherLogs = Array.isArray(raw.otherLogs) ? raw.otherLogs : [];
    s.schemaVersion = SCHEMA_VERSION;
    return s;
  }

  let state = createDefaultState();
  let selectedProductId = null;
  let healthProductId = null;
  let localSaveTimer = null;
  let cloudSyncTimer = null;
  let screenshotPreviews = {}; // memori saja, tidak disimpan
  let screenshotFiles = {};    // memori saja, tidak disimpan
  let cloudAvailable = false;

  const $ = (id) => document.getElementById(id);

  function showBanner(msg) {
    const el = $("bannerAlert");
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function hideBanner() {
    $("bannerAlert").classList.add("hidden");
  }

  function getTodayJakartaISO() {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
    return fmt.format(new Date());
  }

  function parseDateISO(str) {
    if (!str) return null;
    const [y, m, d] = str.split("-").map(Number);
    if (!y || !m || !d) return null;
    return new Date(Date.UTC(y, m - 1, d));
  }

  function diffDays(startStr, endStr) {
    const s = parseDateISO(startStr);
    const e = parseDateISO(endStr);
    if (!s || !e) return null;
    return Math.round((e - s) / 86400000);
  }

  function addDaysISO(dateStr, days) {
    const d = parseDateISO(dateStr);
    if (!d) return "";
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function formatDateID(iso) {
    if (!iso) return "-";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  }

  function num(val) {
    if (val === "" || val === null || val === undefined) return NaN;
    const n = Number(val);
    return Number.isFinite(n) ? n : NaN;
  }

  function fmtNum(v, dec = 2) {
    if (!Number.isFinite(v)) return "-";
    return v.toLocaleString("id-ID", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function fmtRp(v) {
    if (!Number.isFinite(v)) return "-";
    return "Rp " + Math.round(v).toLocaleString("id-ID");
  }

  function timeNowStr() {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date());
  }

  function readLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return migrateState(JSON.parse(raw));
    } catch {
      showBanner("Gagal membaca data lokal (storage bermasalah).");
      return null;
    }
  }

  function writeLocalState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      $("localStatus").textContent = `Tersimpan ✓ (${timeNowStr()})`;
    } catch {
      $("localStatus").textContent = "Gagal simpan lokal!";
      showBanner("Penyimpanan browser penuh atau diblokir. Segera ekspor JSON sebagai cadangan.");
    }
  }

  function scheduleSave() {
    state.updatedAt = new Date().toISOString();
    $("localStatus").textContent = "Menyimpan...";
    clearTimeout(localSaveTimer);
    localSaveTimer = setTimeout(() => {
      writeLocalState();
    }, 500);

    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
      pushCloudState();
    }, 1500);
  }

  function getPasscode() {
    try { return localStorage.getItem(PASSCODE_KEY) || ""; } catch { return ""; }
  }

  async function pullCloudState() {
    const passcode = getPasscode();
    if (!passcode) {
      $("cloudStatus").textContent = "Mode lokal";
      return;
    }
    try {
      const res = await fetch("/api/state", {
        headers: { Authorization: `Bearer ${passcode}` }
      });
      if (res.status === 401) {
        $("cloudStatus").textContent = "Passcode ditolak";
        return;
      }
      if (!res.ok) throw new Error("Cloud tidak tersedia");
      const json = await res.json();
      cloudAvailable = true;
      if (json.state) {
        const cloudState = migrateState(json.state);
        const localTime = Date.parse(state.updatedAt || 0);
        const cloudTime = Date.parse(cloudState.updatedAt || 0);
        if (cloudTime > localTime) {
          state = cloudState;
          writeLocalState();
          renderAll();
          showBanner("Data lokal diperbarui otomatis dengan versi cloud yang lebih baru.");
        }
      }
      $("cloudStatus").textContent = "Tersinkron ke cloud ✓";
      checkScreenshotFeature();
    } catch {
      cloudAvailable = false;
      $("cloudStatus").textContent = "Offline, akan disinkronkan nanti";
    }
  }

  async function pushCloudState() {
    const passcode = getPasscode();
    if (!passcode) return;
    try {
      const res = await fetch("/api/state", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${passcode}`
        },
        body: JSON.stringify(state)
      });
      if (!res.ok) throw new Error("Gagal sinkron");
      cloudAvailable = true;
      $("cloudStatus").textContent = "Tersinkron ke cloud ✓";
    } catch {
      $("cloudStatus").textContent = "Offline, akan disinkronkan nanti";
    }
  }

  async function checkScreenshotFeature() {
    const passcode = getPasscode();
    if (!passcode) {
      $("readScreenshotsBtn").classList.add("hidden");
      return;
    }
    try {
      const res = await fetch("/api/read-screenshots", {
        headers: { Authorization: `Bearer ${passcode}` }
      });
      if (res.ok) {
        const data = await res.json();
        $("readScreenshotsBtn").classList.toggle("hidden", !data.enabled);
      }
    } catch {
      $("readScreenshotsBtn").classList.add("hidden");
    }
  }

  // ===== RUMUS PERHITUNGAN =====
  function calcProductMetrics(p) {
    const st = state.settings;
    const before = p.periods.before;
    const trans = p.periods.transition;
    const learn = p.periods.learning;
    const after = p.periods.after;

    const C = p.changeDate || trans.startDate || "";
    const beforeDays = (diffDays(before.startDate, before.endDate) ?? NaN) + 1;
    const learnDays = (diffDays(learn.startDate, learn.endDate) ?? NaN) + 1;
    const afterDays = (diffDays(after.startDate, after.endDate) ?? NaN) + 1;

    const learningDuration = (C && learn.endDate) ? diffDays(C, learn.endDate) : num(st.learningMinDays);

    const bBiaya = num(before.biaya), bJual = num(before.penjualan);
    const lBiaya = num(learn.biaya), lJual = num(learn.penjualan);
    const aBiaya = num(after.biaya), aJual = num(after.penjualan);

    const roasBefore = (bBiaya > 0 && Number.isFinite(bJual)) ? bJual / bBiaya : NaN;
    const roasLearn = (lBiaya > 0 && Number.isFinite(lJual)) ? lJual / lBiaya : NaN;
    const roasAfter = (aBiaya > 0 && Number.isFinite(aJual)) ? aJual / aBiaya : NaN;

    const salesDayBefore = (beforeDays > 0 && Number.isFinite(bJual)) ? bJual / beforeDays : NaN;
    const salesDayAfter = (afterDays > 0 && Number.isFinite(aJual)) ? aJual / afterDays : NaN;
    const costDayBefore = (beforeDays > 0 && Number.isFinite(bBiaya)) ? bBiaya / beforeDays : NaN;
    const costDayAfter = (afterDays > 0 && Number.isFinite(aBiaya)) ? aBiaya / afterDays : NaN;

    const tOld = num(p.roasOld);
    const tNew = num(p.roasNew);
    const targetEffective = Number.isFinite(tNew)
      ? (p.acceleration ? tNew * (1 - num(st.accelerationDropPct) / 100) : tNew)
      : NaN;

    let factor = 1;
    if (tOld > 0 && targetEffective > 0) {
      factor = Math.min(1, targetEffective / tOld);
    }
    const roasFloor = Number.isFinite(roasBefore)
      ? roasBefore * factor * (1 - num(st.roasDropTolerancePct) / 100)
      : NaN;

    const targetSalesAfter = Number.isFinite(salesDayBefore)
      ? salesDayBefore * (1 + num(st.salesIncreaseTargetPct) / 100)
      : NaN;

    let iRoasText = "-";
    let iRoasVal = NaN;
    if (Number.isFinite(salesDayAfter) && Number.isFinite(salesDayBefore) && Number.isFinite(costDayAfter) && Number.isFinite(costDayBefore)) {
      const denom = costDayAfter - costDayBefore;
      if (denom <= 0) {
        iRoasText = "Biaya tidak naik";
      } else {
        iRoasVal = (salesDayAfter - salesDayBefore) / denom;
        iRoasText = fmtNum(iRoasVal, 2);
      }
    }

    const cekRoas = (Number.isFinite(roasAfter) && Number.isFinite(roasFloor))
      ? (roasAfter >= roasFloor ? "LOLOS" : "BELUM LOLOS")
      : "Belum bisa dinilai";

    const cekSales = (Number.isFinite(salesDayAfter) && Number.isFinite(targetSalesAfter))
      ? (salesDayAfter >= targetSalesAfter ? "LOLOS" : "BELUM LOLOS")
      : "Belum bisa dinilai";

    let stabil = null;
    if (Number.isFinite(roasAfter) && Number.isFinite(roasLearn) && roasLearn > 0) {
      stabil = Math.abs(roasAfter / roasLearn - 1) <= (num(st.stableRoasTolerancePct) / 100);
    }

    const warnings = [];
    if (C && before.endDate && before.endDate >= C) {
      warnings.push(`Before melewati tanggal perubahan (seharusnya selesai sebelum ${formatDateID(C)}).`);
    }
    if (C && learn.startDate && learn.startDate <= C) {
      warnings.push(`Learning mulai sebelum/pada hari transisi (seharusnya mulai ${formatDateID(addDaysISO(C, 1))}).`);
    }
    if (learn.endDate && after.startDate && after.startDate <= learn.endDate) {
      warnings.push(`After mulai sebelum learning selesai (seharusnya mulai ${formatDateID(addDaysISO(learn.endDate, 1))}).`);
    }

    const validAfterDays = Number.isFinite(afterDays) && afterDays > 0 ? afterDays : 0;
    const evalLimit = num(st.afterEvalDays) || 7;
    let conclusion = "";
    let badgeClass = "badge-gray";

    if (validAfterDays === 0) {
      conclusion = "MASIH LEARNING, jangan ubah pengaturan iklan";
      badgeClass = "badge-gray";
    } else if (validAfterDays < evalLimit) {
      conclusion = `BELUM FINAL: After ${validAfterDays}/${evalLimit} hari`;
      badgeClass = "badge-gray";
    } else if (!Number.isFinite(roasBefore) || !Number.isFinite(salesDayBefore)) {
      conclusion = "Lengkapi data Before";
      badgeClass = "badge-gray";
    } else if (cekRoas === "LOLOS" && cekSales === "LOLOS") {
      conclusion = "LANJUTKAN";
      badgeClass = "badge-green";
    } else if (cekSales === "LOLOS" && cekRoas === "BELUM LOLOS") {
      conclusion = "EVALUASI: penjualan naik, tapi ROAS turun melewati batas";
      badgeClass = "badge-yellow";
    } else if (cekRoas === "LOLOS" && cekSales === "BELUM LOLOS") {
      conclusion = "EVALUASI: ROAS aman, tapi penjualan belum naik sesuai target";
      badgeClass = "badge-yellow";
    } else {
      conclusion = "KEMBALIKAN: penjualan tidak naik & ROAS turun";
      badgeClass = "badge-red";
    }

    let learningStatus = "Tanggal perubahan belum diisi";
    if (C) {
      const today = getTodayJakartaISO();
      const daySinceC = diffDays(C, today);
      const learnTarget = num(st.learningMinDays) || 7;
      const afterStartExpected = addDaysISO(C, learnTarget + 1);
      if (daySinceC < 0) {
        learningStatus = `Terjadwal mulai ${formatDateID(C)}`;
      } else if (daySinceC >= 1 && daySinceC <= learnTarget) {
        learningStatus = `Learning hari ke-${daySinceC}/${learnTarget}`;
      } else if (daySinceC > learnTarget && validAfterDays === 0) {
        learningStatus = `Learning selesai, ambil data After mulai ${formatDateID(afterStartExpected)}`;
      } else if (validAfterDays > 0 && validAfterDays < evalLimit) {
        learningStatus = `After berjalan (${validAfterDays}/${evalLimit} hari)`;
      } else if (validAfterDays >= evalLimit) {
        learningStatus = "After siap dievaluasi";
      } else if (daySinceC > learnTarget + evalLimit) {
        learningStatus = "Terlambat diisi";
      }
    }

    return {
      C, beforeDays, learnDays, afterDays: validAfterDays, learningDuration,
      roasBefore, roasLearn, roasAfter, stabil, roasFloor,
      salesDayBefore, salesDayAfter, costDayBefore, costDayAfter,
      targetSalesAfter, iRoasText, iRoasVal, cekRoas, cekSales,
      conclusion, badgeClass, warnings, learningStatus
    };
  }

  // ===== RENDER TAB HARI INI =====
  function renderToday() {
    $("todayDateLabel").textContent = `Tanggal hari ini (Asia/Jakarta): ${formatDateID(getTodayJakartaISO())}`;
    const wrap = $("todayCards");
    wrap.textContent = "";

    const active = state.products.filter((p) => !p.archived);
    if (active.length === 0) {
      const empty = document.createElement("div");
      empty.className = "card muted";
      empty.textContent = "Belum ada perubahan aktif. Klik '+ Tambah Perubahan' untuk mulai melacak.";
      wrap.appendChild(empty);
      return;
    }

    active.forEach((p) => {
      const m = calcProductMetrics(p);
      const card = document.createElement("div");
      card.className = "card";

      const title = document.createElement("h3");
      title.textContent = p.name || "Tanpa Nama";
      card.appendChild(title);

      const dt = document.createElement("p");
      dt.className = "small muted";
      dt.textContent = `Tgl perubahan: ${m.C ? formatDateID(m.C) : "Belum diisi"}`;
      card.appendChild(dt);

      const status = document.createElement("p");
      const stBadge = document.createElement("span");
      stBadge.className = "badge badge-gray";
      stBadge.textContent = m.learningStatus;
      status.appendChild(stBadge);
      card.appendChild(status);

      const conc = document.createElement("p");
      conc.className = "small";
      const cBadge = document.createElement("span");
      cBadge.className = `badge ${m.badgeClass}`;
      cBadge.textContent = m.conclusion;
      conc.appendChild(cBadge);
      card.appendChild(conc);

      const btns = document.createElement("div");
      btns.className = "btn-row";

      const contBtn = document.createElement("button");
      contBtn.className = "btn btn-primary";
      contBtn.type = "button";
      contBtn.textContent = "Lanjutkan isi";
      contBtn.onclick = () => {
        selectedProductId = p.id;
        switchTab("performance");
        renderPerformance();
      };
      btns.appendChild(contBtn);

      const archBtn = document.createElement("button");
      archBtn.className = "btn btn-secondary";
      archBtn.type = "button";
      archBtn.textContent = "Tandai selesai/arsipkan";
      archBtn.onclick = () => {
        if (!confirm(`Arsipkan "${p.name}" ke tab Riwayat?`)) return;
        p.archived = true;
        p.archivedConclusion = m.conclusion;
        p.archivedAt = new Date().toISOString();
        scheduleSave();
        renderAll();
      };
      btns.appendChild(archBtn);

      card.appendChild(btns);
      wrap.appendChild(card);
    });
  }

  // ===== RENDER TAB PERUBAHAN & PERFORMA =====
  function renderPerformance() {
    const active = state.products.filter((p) => !p.archived);
    if (!selectedProductId || !active.some((p) => p.id === selectedProductId)) {
      selectedProductId = active[0]?.id || null;
    }

    const tbody = $("productsTbody");
    tbody.textContent = "";
    active.forEach((p) => {
      const tr = document.createElement("tr");

      // Nama produk
      const tdName = document.createElement("td");
      const inName = document.createElement("input");
      inName.type = "text";
      inName.value = p.name;
      inName.onchange = () => { p.name = inName.value.trim() || "Produk"; scheduleSave(); renderAll(); };
      tdName.appendChild(inName);
      tr.appendChild(tdName);

      // Tgl perubahan
      const tdDate = document.createElement("td");
      const inDate = document.createElement("input");
      inDate.type = "date";
      inDate.value = p.changeDate || "";
      inDate.onchange = () => { p.changeDate = inDate.value; scheduleSave(); renderResults(); renderToday(); };
      tdDate.appendChild(inDate);
      tr.appendChild(tdDate);

      // ROAS lama
      const tdOld = document.createElement("td");
      const inOld = document.createElement("input");
      inOld.type = "number"; inOld.step = "0.01"; inOld.value = p.roasOld;
      inOld.oninput = () => { p.roasOld = inOld.value; scheduleSave(); renderResults(); };
      tdOld.appendChild(inOld);
      tr.appendChild(tdOld);

      // ROAS baru
      const tdNew = document.createElement("td");
      const inNew = document.createElement("input");
      inNew.type = "number"; inNew.step = "0.01"; inNew.value = p.roasNew;
      inNew.oninput = () => { p.roasNew = inNew.value; scheduleSave(); renderResults(); };
      tdNew.appendChild(inNew);
      tr.appendChild(tdNew);

      // Akselerasi
      const tdAcc = document.createElement("td");
      const selAcc = document.createElement("select");
      [["off", "Off"], ["on", "On"]].forEach(([val, lbl]) => {
        const o = document.createElement("option");
        o.value = val; o.textContent = lbl;
        if ((p.acceleration ? "on" : "off") === val) o.selected = true;
        selAcc.appendChild(o);
      });
      selAcc.onchange = () => { p.acceleration = selAcc.value === "on"; scheduleSave(); renderResults(); };
      tdAcc.appendChild(selAcc);
      tr.appendChild(tdAcc);

      // Modal Before & After (vertikal)
      ["Before", "After"].forEach((which) => {
        const modeKey = `budget${which}Mode`;
        const valKey = `budget${which}Value`;
        const tdB = document.createElement("td");
        const box = document.createElement("div");
        box.className = "vertical-cell";
        const sel = document.createElement("select");
        [["unlimited", "∞ Tak terbatas"], ["number", "Isi angka"]].forEach(([val, lbl]) => {
          const o = document.createElement("option");
          o.value = val; o.textContent = lbl;
          if (p[modeKey] === val) o.selected = true;
          sel.appendChild(o);
        });
        const inB = document.createElement("input");
        inB.type = "number"; inB.placeholder = "Rp / hari"; inB.value = p[valKey] || "";
        if (p[modeKey] !== "number") inB.classList.add("hidden");

        sel.onchange = () => {
          p[modeKey] = sel.value;
          inB.classList.toggle("hidden", sel.value !== "number");
          scheduleSave();
        };
        inB.oninput = () => { p[valKey] = inB.value; scheduleSave(); };
        box.appendChild(sel);
        box.appendChild(inB);
        tdB.appendChild(box);
        tr.appendChild(tdB);
      });

      // Aksi
      const tdAct = document.createElement("td");
      const delBtn = document.createElement("button");
      delBtn.className = "btn btn-danger-outline";
      delBtn.type = "button";
      delBtn.textContent = "Hapus";
      delBtn.onclick = () => {
        if (!confirm(`Hapus produk "${p.name}" secara permanen?`)) return;
        state.products = state.products.filter((x) => x.id !== p.id);
        scheduleSave();
        renderAll();
      };
      tdAct.appendChild(delBtn);
      tr.appendChild(tdAct);

      tbody.appendChild(tr);
    });

    // Dropdown produk terpilih
    const sel = $("selectedProductSelect");
    sel.textContent = "";
    active.forEach((p) => {
      const o = document.createElement("option");
      o.value = p.id; o.textContent = p.name;
      if (p.id === selectedProductId) o.selected = true;
      sel.appendChild(o);
    });
    sel.onchange = () => { selectedProductId = sel.value; renderPeriodCards(); };

    renderPeriodCards();
    renderResults();
    renderOtherLogs();
  }

  function renderPeriodCards() {
    const grid = $("periodCardsGrid");
    grid.textContent = "";
    const p = state.products.find((x) => x.id === selectedProductId);
    if (!p) {
      grid.textContent = "Tambahkan produk terlebih dahulu untuk mengisi performa 4 periode.";
      return;
    }

    PERIOD_META.forEach((meta) => {
      const per = p.periods[meta.key];
      const card = document.createElement("div");
      card.className = "period-card";

      const h = document.createElement("h4");
      h.textContent = meta.label;
      card.appendChild(h);

      // File chooser screenshot
      const fgFile = document.createElement("div");
      fgFile.className = "form-group";
      const lblFile = document.createElement("label");
      lblFile.textContent = "Screenshot (pratinjau saja)";
      const fileIn = document.createElement("input");
      fileIn.type = "file"; fileIn.accept = "image/*";
      const prevKey = `${p.id}_${meta.key}`;
      const img = document.createElement("img");
      img.className = "preview-img";
      if (screenshotPreviews[prevKey]) {
        img.src = screenshotPreviews[prevKey];
      } else {
        img.classList.add("hidden");
      }
      fileIn.onchange = () => {
        const f = fileIn.files[0];
        if (!f) return;
        screenshotFiles[prevKey] = f;
        const url = URL.createObjectURL(f);
        screenshotPreviews[prevKey] = url;
        img.src = url;
        img.classList.remove("hidden");
      };
      fgFile.appendChild(lblFile);
      fgFile.appendChild(fileIn);
      fgFile.appendChild(img);
      card.appendChild(fgFile);

      const fields = [
        ["startDate", "Mulai", "date"],
        ["endDate", "Akhir", "date"],
        ["biaya", "Biaya Iklan (Rp)", "number"],
        ["dilihat", "Iklan Dilihat", "number"],
        ["klik", "Jumlah Klik", "number"],
        ["terjual", "Produk Terjual", "number"],
        ["penjualan", "Penjualan (Rp)", "number"]
      ];
      fields.forEach(([key, label, type]) => {
        const fg = document.createElement("div");
        fg.className = "form-group";
        const lbl = document.createElement("label");
        lbl.textContent = label;
        const inp = document.createElement("input");
        inp.type = type;
        inp.value = per[key] ?? "";
        inp.oninput = () => {
          per[key] = inp.value;
          if (meta.key === "transition" && key === "startDate" && !p.changeDate && inp.value) {
            p.changeDate = inp.value;
          }
          scheduleSave();
          renderResults();
          renderToday();
        };
        fg.appendChild(lbl);
        fg.appendChild(inp);
        card.appendChild(fg);
      });

      grid.appendChild(card);
    });
  }

  function renderResults() {
    const tbody = $("resultsTbody");
    const warnBox = $("periodWarningsBox");
    tbody.textContent = "";
    warnBox.textContent = "";

    const active = state.products.filter((p) => !p.archived);
    active.forEach((p) => {
      const m = calcProductMetrics(p);
      m.warnings.forEach((w) => {
        const d = document.createElement("div");
        d.className = "warning-item";
        d.textContent = `[${p.name}] ${w}`;
        warnBox.appendChild(d);
      });

      const tr = document.createElement("tr");
      const cells = [
        p.name,
        m.C ? formatDateID(m.C) : "-",
        m.learningStatus,
        m.afterDays > 0 ? String(m.afterDays) : "0",
        fmtNum(m.roasBefore),
        fmtNum(m.roasLearn),
        fmtNum(m.roasAfter),
        m.stabil === null ? "-" : (m.stabil ? "Ya" : "Tidak"),
        fmtNum(m.roasFloor),
        fmtRp(m.salesDayBefore),
        fmtRp(m.salesDayAfter),
        fmtRp(m.targetSalesAfter),
        m.iRoasText,
        m.cekRoas,
        m.cekSales
      ];
      cells.forEach((txt) => {
        const td = document.createElement("td");
        td.textContent = txt;
        tr.appendChild(td);
      });

      const tdConc = document.createElement("td");
      const b = document.createElement("span");
      b.className = `badge ${m.badgeClass}`;
      b.textContent = m.conclusion;
      tdConc.appendChild(b);
      tr.appendChild(tdConc);

      tbody.appendChild(tr);
    });
  }

  function renderOtherLogs() {
    const ul = $("otherLogsList");
    ul.textContent = "";
    state.otherLogs.forEach((log, idx) => {
      const li = document.createElement("li");
      const span = document.createElement("span");
      span.textContent = `${formatDateID(log.date)} — ${log.text}`;
      const btn = document.createElement("button");
      btn.className = "btn btn-danger-outline";
      btn.type = "button";
      btn.textContent = "Hapus";
      btn.onclick = () => {
        if (!confirm("Hapus catatan log ini?")) return;
        state.otherLogs.splice(idx, 1);
        scheduleSave();
        renderOtherLogs();
      };
      li.appendChild(span);
      li.appendChild(btn);
      ul.appendChild(li);
    });
  }

  // ===== RENDER TAB STORE HEALTH CHECK =====
  function renderHealth() {
    const active = state.products.filter((p) => !p.archived);
    if (!healthProductId || !active.some((p) => p.id === healthProductId)) {
      healthProductId = active[0]?.id || null;
    }
    const sel = $("healthProductSelect");
    sel.textContent = "";
    active.forEach((p) => {
      const o = document.createElement("option");
      o.value = p.id; o.textContent = p.name;
      if (p.id === healthProductId) o.selected = true;
      sel.appendChild(o);
    });
    sel.onchange = () => { healthProductId = sel.value; renderHealth(); };

    const list = $("healthList");
    list.textContent = "";
    const p = active.find((x) => x.id === healthProductId);
    if (!p) {
      list.textContent = "Tambahkan produk terlebih dahulu.";
      return;
    }

    HEALTH_ASPECTS.forEach((aspect) => {
      const entry = p.health[aspect] || { status: "Belum dicek", note: "" };
      const box = document.createElement("div");
      box.className = "period-card";
      const h = document.createElement("h4");
      h.textContent = aspect;
      box.appendChild(h);

      const s = document.createElement("select");
      ["Belum dicek", "Aman", "Perlu perhatian", "Bermasalah"].forEach((opt) => {
        const o = document.createElement("option");
        o.value = opt; o.textContent = opt;
        if (entry.status === opt) o.selected = true;
        s.appendChild(o);
      });
      s.onchange = () => {
        p.health[aspect] = { ...entry, status: s.value };
        scheduleSave();
      };
      box.appendChild(s);

      const ta = document.createElement("textarea");
      ta.placeholder = "Catatan singkat...";
      ta.value = entry.note || "";
      ta.style.marginTop = "0.45rem";
      ta.oninput = () => {
        p.health[aspect] = { ...entry, note: ta.value };
        scheduleSave();
      };
      box.appendChild(ta);

      list.appendChild(box);
    });
  }

  // ===== RENDER TAB DIAGNOSA =====
  function computeDiagnosesForProduct(p) {
    const m = calcProductMetrics(p);
    if (m.conclusion === "LANJUTKAN") return { skip: true, items: [], missing: [] };

    const missing = [];
    if (!m.C) missing.push("Tanggal perubahan");
    if (!Number.isFinite(m.roasBefore)) missing.push("Data Before (biaya/penjualan)");
    if (!Number.isFinite(m.roasAfter)) missing.push("Data After (biaya/penjualan)");

    const candidates = [];

    // 1. Evaluasi sebelum stabil
    if (m.warnings.length > 0 || m.stabil === false) {
      let score = 4 + (m.warnings.length > 0 ? 1 : 0);
      candidates.push({
        key: "unstable",
        score,
        title: `${p.name}: Evaluasi sebelum performa stabil`,
        reason: "Terdapat peringatan rentang tanggal periode atau ROAS After belum stabil dibandingkan Learning.",
        evidence: `Stabil?: ${m.stabil === false ? "Tidak" : "-"} | Peringatan: ${m.warnings.length}`,
        validate: "Perbaiki tanggal periode dan tunggu hingga performa stabil selama 7 hari penuh."
      });
    }

    // 2. Tambahan biaya belum sepadan
    if (Number.isFinite(m.costDayBefore) && m.costDayBefore > 0 && Number.isFinite(m.costDayAfter)) {
      const costPct = (m.costDayAfter / m.costDayBefore - 1) * 100;
      const salesPct = (Number.isFinite(m.salesDayBefore) && m.salesDayBefore > 0 && Number.isFinite(m.salesDayAfter))
        ? (m.salesDayAfter / m.salesDayBefore - 1) * 100 : -999;
      if (costPct > 5 && salesPct < costPct) {
        let score = 2;
        if (m.cekRoas === "BELUM LOLOS") score += 2;
        if (m.cekSales === "BELUM LOLOS") score += 1;
        candidates.push({
          key: "cost_inefficient",
          score,
          title: `${p.name}: Tambahan biaya belum sepadan`,
          reason: "Biaya iklan per hari naik lebih dari 5%, tetapi pertumbuhan penjualan per hari lebih lambat.",
          evidence: `Biaya/hari ${fmtNum(costPct, 1)}% | Penjualan/hari ${salesPct === -999 ? "-" : fmtNum(salesPct, 1) + "%"} | ROAS After ${fmtNum(m.roasAfter)} | iROAS ${m.iRoasText}`,
          validate: "Cek kata kunci atau penempatan yang menyerap biaya besar tanpa konversi."
        });
      }
    }

    // 3. ROAS aman tapi penjualan belum naik sesuai target
    if (m.cekRoas === "LOLOS" && m.cekSales === "BELUM LOLOS") {
      candidates.push({
        key: "roas_safe_low_sales",
        score: 2,
        title: `${p.name}: ROAS aman tetapi penjualan belum naik sesuai target`,
        reason: "Efisiensi iklan terjaga, namun volume penjualan harian masih di bawah target.",
        evidence: `ROAS After ${fmtNum(m.roasAfter)} (batas bawah ${fmtNum(m.roasFloor)}) | Penjualan/hari ${fmtRp(m.salesDayAfter)} vs target ${fmtRp(m.targetSalesAfter)}`,
        validate: "Cek apakah trafik (dilihat/klik) kurang atau ada hambatan konversi di halaman produk."
      });
    }

    // 4. Modal harian tidak terserap
    if (p.budgetAfterMode === "number" && num(p.budgetAfterValue) > 0 && Number.isFinite(m.costDayAfter)) {
      const cap = num(p.budgetAfterValue);
      if (m.costDayAfter < 0.7 * cap) {
        candidates.push({
          key: "budget_unabsorbed",
          score: 3,
          title: `${p.name}: Modal harian tidak terserap`,
          reason: "Biaya harian After kurang dari 70% dari modal harian yang ditetapkan.",
          evidence: `Biaya/hari ${fmtRp(m.costDayAfter)} vs Modal ${fmtRp(cap)} (${fmtNum((m.costDayAfter / cap) * 100, 1)}%)`,
          validate: "Target ROAS mungkin terlalu tinggi atau volume pencarian kata kunci terbatas."
        });
      }
    }

    // 5. Checklist toko ada masalah
    const badHealth = HEALTH_ASPECTS.filter((a) => {
      const st = p.health[a]?.status;
      return st === "Perlu perhatian" || st === "Bermasalah";
    });
    if (badHealth.length > 0) {
      candidates.push({
        key: "health_issues",
        score: 2 + badHealth.length,
        title: `${p.name}: Ada aspek Store Health Check bermasalah`,
        reason: "Faktor di luar iklan dapat memengaruhi performa konversi.",
        evidence: `Aspek: ${badHealth.join(", ")}`,
        validate: "Tinjau catatan pada tab Store Health Check dan perbaiki aspek prioritas."
      });
    }

    // 6. Log perubahan lain terisi
    if (state.otherLogs.length > 0) {
      candidates.push({
        key: "other_logs",
        score: 2,
        title: `${p.name}: Ada perubahan non-iklan yang tercatat`,
        reason: "Perubahan foto, judul, harga, atau voucher bisa memengaruhi CTR dan konversi.",
        evidence: `${state.otherLogs.length} catatan di log perubahan lain.`,
        validate: "Bandingkan tanggal perubahan di log dengan periode After."
      });
    }

    // 7. Tidak ada dugaan padahal data lengkap
    if (candidates.length === 0 && missing.length === 0) {
      candidates.push({
        key: "unknown",
        score: 1,
        title: `${p.name}: Penyebab belum terlihat dari data`,
        reason: "Semua indikator aturan aman atau tidak memicu dugaan spesifik.",
        evidence: `ROAS After ${fmtNum(m.roasAfter)} | Penjualan/hari ${fmtRp(m.salesDayAfter)}`,
        validate: "Lakukan pengecekan manual pada kompetitor, tren musiman, atau kualitas trafik."
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    return { skip: false, items: candidates.slice(0, 3), missing };
  }

  function renderDiagnosis() {
    const missingBox = $("diagnosisMissingData");
    const container = $("diagnosisContainer");
    missingBox.textContent = "";
    container.textContent = "";

    const active = state.products.filter((p) => !p.archived);
    const allMissing = [];

    active.forEach((p) => {
      const res = computeDiagnosesForProduct(p);
      if (res.skip) return;
      if (res.missing.length > 0) allMissing.push(`${p.name}: ${res.missing.join(", ")}`);

      const card = document.createElement("div");
      card.className = "card";
      const h = document.createElement("h3");
      h.textContent = p.name;
      card.appendChild(h);

      res.items.forEach((it) => {
        const saved = p.diagnosisValidations[it.key] || { status: "Belum divalidasi", note: "" };
        const div = document.createElement("div");
        div.className = "diag-item";

        const title = document.createElement("strong");
        title.textContent = `${it.title} (Skor: ${it.score})`;
        div.appendChild(title);

        const r = document.createElement("p"); r.className = "small"; r.textContent = `Alasan: ${it.reason}`;
        const e = document.createElement("p"); e.className = "small"; e.textContent = `Bukti: ${it.evidence}`;
        const v = document.createElement("p"); v.className = "small"; v.textContent = `Cara validasi: ${it.validate}`;
        div.appendChild(r); div.appendChild(e); div.appendChild(v);

        const controls = document.createElement("div");
        controls.className = "inline-controls";
        const sel = document.createElement("select");
        ["Belum divalidasi", "Sesuai", "Sebagian sesuai", "Tidak sesuai"].forEach((opt) => {
          const o = document.createElement("option");
          o.value = opt; o.textContent = opt;
          if (saved.status === opt) o.selected = true;
          sel.appendChild(o);
        });
        const note = document.createElement("input");
        note.type = "text"; note.placeholder = "Catatan validasi..."; note.value = saved.note || "";
        sel.onchange = () => { p.diagnosisValidations[it.key] = { ...saved, status: sel.value }; scheduleSave(); };
        note.oninput = () => { p.diagnosisValidations[it.key] = { ...saved, note: note.value }; scheduleSave(); };
        controls.appendChild(sel);
        controls.appendChild(note);
        div.appendChild(controls);

        card.appendChild(div);
      });
      container.appendChild(card);
    });

    const mh = document.createElement("h3");
    mh.textContent = "Data yang Masih Kurang";
    missingBox.appendChild(mh);
    if (allMissing.length === 0) {
      const p = document.createElement("p"); p.className = "small muted"; p.textContent = "Tidak ada data penting yang kosong pada produk yang didiagnosa.";
      missingBox.appendChild(p);
    } else {
      const ul = document.createElement("ul");
      allMissing.forEach((m) => { const li = document.createElement("li"); li.className = "small"; li.textContent = m; ul.appendChild(li); });
      missingBox.appendChild(ul);
    }
  }

  // ===== RENDER TAB RIWAYAT =====
  function renderHistory() {
    const wrap = $("historyCards");
    wrap.textContent = "";
    const archived = state.products.filter((p) => p.archived);
    if (archived.length === 0) {
      const empty = document.createElement("div");
      empty.className = "card muted";
      empty.textContent = "Belum ada perubahan yang diarsipkan.";
      wrap.appendChild(empty);
      return;
    }
    archived.forEach((p) => {
      const card = document.createElement("div");
      card.className = "card";
      const h = document.createElement("h3"); h.textContent = p.name;
      const dt = document.createElement("p"); dt.className = "small muted"; dt.textContent = `Diarsipkan: ${p.archivedAt ? formatDateID(p.archivedAt.slice(0, 10)) : "-"}`;
      const conc = document.createElement("p"); conc.textContent = `Kesimpulan: ${p.archivedConclusion || "-"}`;
      const btn = document.createElement("button");
      btn.className = "btn btn-secondary"; btn.type = "button"; btn.textContent = "Kembalikan ke Aktif";
      btn.onclick = () => {
        p.archived = false;
        scheduleSave();
        renderAll();
      };
      card.appendChild(h); card.appendChild(dt); card.appendChild(conc); card.appendChild(btn);
      wrap.appendChild(card);
    });
  }

  // ===== RENDER TAB PENGATURAN =====
  function renderSettings() {
    const grid = $("generalSettingsGrid");
    grid.textContent = "";
    const items = [
      ["learningMinDays", "Learning minimal (hari)"],
      ["learningMaxDays", "Learning maksimal (hari)"],
      ["stableRoasTolerancePct", "Batas ROAS stabil (±%)"],
      ["afterEvalDays", "Hari After untuk evaluasi"],
      ["salesIncreaseTargetPct", "Target kenaikan penjualan/hari (%)"],
      ["roasDropTolerancePct", "Toleransi penurunan ROAS (%)"],
      ["accelerationDropPct", "Penurunan target ROAS Akselerasi On (%)"]
    ];
    items.forEach(([key, label]) => {
      const fg = document.createElement("div");
      fg.className = "form-group";
      const lbl = document.createElement("label"); lbl.textContent = label;
      const inp = document.createElement("input"); inp.type = "number"; inp.value = state.settings[key];
      inp.oninput = () => { state.settings[key] = num(inp.value) || 0; scheduleSave(); renderResults(); renderToday(); renderDiagnosis(); };
      fg.appendChild(lbl); fg.appendChild(inp);
      grid.appendChild(fg);
    });
  }

  function renderAll() {
    renderToday();
    renderPerformance();
    renderHealth();
    renderDiagnosis();
    renderHistory();
    renderSettings();
  }

  function switchTab(tabId) {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabId}`));
  }

  // ===== KOMPRES & BACA SCREENSHOT =====
  async function resizeImageToBase64(file, maxDim = 1000) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        resolve({ base64: dataUrl.split(",")[1], mediaType: "image/jpeg" });
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  async function handleReadScreenshots() {
    const p = state.products.find((x) => x.id === selectedProductId);
    if (!p) return;
    const passcode = getPasscode();
    const warnBox = $("screenshotWarnings");
    warnBox.textContent = "";

    const images = [];
    for (const meta of PERIOD_META) {
      const f = screenshotFiles[`${p.id}_${meta.key}`];
      if (!f) continue;
      const resized = await resizeImageToBase64(f);
      images.push({ key: meta.key, ...resized });
    }
    if (images.length === 0) {
      alert("Pilih minimal satu screenshot pada kartu periode terlebih dahulu.");
      return;
    }

    $("readScreenshotsBtn").textContent = "Membaca...";
    $("readScreenshotsBtn").disabled = true;
    try {
      const res = await fetch("/api/read-screenshots", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${passcode}` },
        body: JSON.stringify({ images, changeDate: p.changeDate || "" })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal membaca screenshot");

      const list = json.data?.periods || [];
      list.forEach((item) => {
        if (!p.periods[item.key]) return;
        const target = p.periods[item.key];
        if (item.startDate) target.startDate = item.startDate;
        if (item.endDate) target.endDate = item.endDate;
        ["biaya", "dilihat", "klik", "terjual", "penjualan"].forEach((k) => {
          if (Number.isFinite(Number(item[k]))) target[k] = String(item[k]);
        });
        if (item.isEstimate) {
          const d = document.createElement("div"); d.className = "warning-item";
          d.textContent = `[${item.key}] Angka mengandung "k" (perkiraan). Harap koreksi manual bila perlu.`;
          warnBox.appendChild(d);
        }
        if (item.biaya > 0 && item.penjualan >= 0 && item.roas > 0) {
          const calcRoas = item.penjualan / item.biaya;
          if (Math.abs(calcRoas - item.roas) / item.roas > 0.02) {
            const d = document.createElement("div"); d.className = "warning-item";
            d.textContent = `[${item.key}] ROAS di gambar (${item.roas}) berbeda >2% dari penjualan/biaya (${calcRoas.toFixed(2)}).`;
            warnBox.appendChild(d);
          }
        }
      });
      scheduleSave();
      renderPerformance();
    } catch (err) {
      alert(err.message);
    } finally {
      $("readScreenshotsBtn").textContent = "Baca Screenshot";
      $("readScreenshotsBtn").disabled = false;
    }
  }

  // ===== EKSPOR / IMPOR & UNDUH DIAGNOSA =====
  function downloadText(filename, text, type = "text/plain;charset=utf-8") {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  function initEvents() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });

    const addProd = () => {
      const p = createEmptyProduct(`Produk ${state.products.length + 1}`);
      state.products.push(p);
      selectedProductId = p.id;
      scheduleSave();
      switchTab("performance");
      renderAll();
    };
    $("addProductBtn").onclick = addProd;
    $("quickAddProductBtn").onclick = addProd;

    $("addLogBtn").onclick = () => {
      const text = $("logTextInput").value.trim();
      const date = $("logDateInput").value || getTodayJakartaISO();
      if (!text) return;
      state.otherLogs.unshift({ date, text });
      $("logTextInput").value = "";
      scheduleSave();
      renderOtherLogs();
    };

    $("exportJsonBtn").onclick = () => {
      downloadText(`backup-iklan-shopee-${getTodayJakartaISO()}.json`, JSON.stringify(state, null, 2), "application/json");
    };

    $("importJsonInput").onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || !parsed.schemaVersion || !Array.isArray(parsed.products)) {
            throw new Error("Format JSON tidak sesuai skema aplikasi.");
          }
          if (!confirm("Impor akan MENIMPA seluruh data saat ini. Pilih OK untuk Timpa semua, atau Cancel untuk Batal.")) return;
          state = migrateState(parsed);
          writeLocalState();
          pushCloudState();
          renderAll();
          showBanner("Data berhasil dipulihkan dari file JSON.");
        } catch (err) {
          alert("Gagal impor: " + err.message);
        } finally {
          e.target.value = "";
        }
      };
      reader.readAsText(f);
    };

    $("downloadDiagnosisBtn").onclick = () => {
      const lines = [`HASIL DIAGNOSA IKLAN SHOPEE (${formatDateID(getTodayJakartaISO())})`, ""];
      state.products.filter((p) => !p.archived).forEach((p) => {
        const res = computeDiagnosesForProduct(p);
        if (res.skip) return;
        lines.push(`=== ${p.name} ===`);
        res.items.forEach((it) => {
          const val = p.diagnosisValidations[it.key] || {};
          lines.push(`- [Skor ${it.score}] ${it.title}`);
          lines.push(`  Alasan: ${it.reason}`);
          lines.push(`  Bukti: ${it.evidence}`);
          lines.push(`  Validasi: ${val.status || "Belum divalidasi"} ${val.note ? "(" + val.note + ")" : ""}`);
        });
        lines.push("");
      });
      downloadText(`diagnosa-iklan-${getTodayJakartaISO()}.txt`, lines.join("\n"));
    };

    $("forceSyncBtn").onclick = () => pullCloudState();
    $("readScreenshotsBtn").onclick = handleReadScreenshots;

    $("themeToggleBtn").onclick = () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem(THEME_KEY, next); } catch {}
    };

    $("loginSubmitBtn").onclick = async () => {
      const pc = $("passcodeInput").value.trim();
      if (!pc) { $("loginError").textContent = "Passcode tidak boleh kosong."; return; }
      try {
        const res = await fetch("/api/state", { headers: { Authorization: `Bearer ${pc}` } });
        if (res.status === 401) { $("loginError").textContent = "Passcode salah."; return; }
        localStorage.setItem(PASSCODE_KEY, pc);
        $("loginOverlay").classList.add("hidden");
        await pullCloudState();
      } catch {
        $("loginError").textContent = "Server tidak terjangkau. Anda bisa lanjut mode lokal.";
      }
    };

    $("loginLocalBtn").onclick = () => {
      $("loginOverlay").classList.add("hidden");
    };

    $("logoutPasscodeBtn").onclick = () => {
      if (!confirm("Keluar dari sesi passcode cloud? Data lokal tetap aman.")) return;
      try { localStorage.removeItem(PASSCODE_KEY); } catch {}
      $("cloudStatus").textContent = "Mode lokal";
      $("loginOverlay").classList.remove("hidden");
    };
  }

  function bootstrap() {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);
      if (savedTheme) document.documentElement.setAttribute("data-theme", savedTheme);
    } catch {}

    const local = readLocalState();
    if (local) state = local;
    $("logDateInput").value = getTodayJakartaISO();
    $("localStatus").textContent = `Tersimpan ✓ (${timeNowStr()})`;

    initEvents();
    renderAll();

    if (!getPasscode()) {
      $("loginOverlay").classList.remove("hidden");
    } else {
      pullCloudState();
    }
  }

  bootstrap();
})();
