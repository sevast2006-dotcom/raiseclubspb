// admin.js — full admin panel logic
// Uses session auth via /api/admin_auth.php and /api/admin_login.php

const API = {
  auth: "/api/admin_auth.php",
  login: "/api/admin_login.php",
  players: "/api/players.php",
  tournaments: "/api/tournaments.php",
  registrations: "/api/registrations.php",
  results: "/api/tournament_results.php",
};

const els = (q) => document.querySelector(q);
const elsa = (q) => Array.from(document.querySelectorAll(q));

function show(el) { if (el) el.classList.remove("hidden"); }
function hide(el) { if (el) el.classList.add("hidden"); }

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}


function formatDateDMY(dateStr) {
  const s = String(dateStr ?? "").trim();
  if (!s) return "";
  if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(s)) {
    const parts = s.split(".");
    return String(parts[0]).padStart(2,"0") + "." + String(parts[1]).padStart(2,"0") + "." + parts[2];
  }
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    return String(m[3]).padStart(2,"0") + "." + String(m[2]).padStart(2,"0") + "." + m[1];
  }
  const dt = new Date(s);
  if (!isNaN(dt.getTime())) {
    const d = String(dt.getDate()).padStart(2,"0");
    const mo = String(dt.getMonth()+1).padStart(2,"0");
    const y = String(dt.getFullYear());
    return `${d}.${mo}.${y}`;
  }
  return s;
}

function mkBtn(text, cls) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.className = cls || "btn";
  return b;
}

async function apiFetch(url, opts = {}) {
  const res = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && data.error) ? data.error : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}


/* -------------------- EXPORTS -------------------- */
function csvValue(v) {
  const s = String(v ?? "");
  const needs = /[",\n\r]/.test(s);
  const esc = s.replace(/"/g, '""');
  return needs ? `"${esc}"` : esc;
}

function downloadTextFile(filename, text, mime = "text/plain;charset=utf-8") {
  // BOM for Excel when CSV in UTF-8
  const bom = (mime.includes("text/csv")) ? "\ufeff" : "";
  const blob = new Blob([bom + text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadTournamentRegistrationsCSV(tournamentId, tournamentTitle = "") {
  if (!tournamentId) throw new Error("tournament_id required");
  const regs = await apiFetch(`${API.registrations}?tournament_id=${encodeURIComponent(tournamentId)}`);
  const rows = Array.isArray(regs) ? regs : [];

  // основной список (не ожидание) сверху, затем ожидание
  const seatedOrMain = rows.filter(r => r.waiting_position == null);
  const waiting = rows.filter(r => r.waiting_position != null).sort((a,b)=>Number(a.waiting_position||0)-Number(b.waiting_position||0));
  const ordered = [...seatedOrMain, ...waiting];

  const header = ["#", "player_id", "telegram_id", "username", "nickname", "name", "status", "waiting_position", "seat_status", "created_at"];
  const lines = [header.map(csvValue).join(",")];

  ordered.forEach((r, idx) => {
    lines.push([
      idx + 1,
      r.player_id ?? "",
      r.telegram_id ?? r.tg_id ?? "",
      r.username ?? "",
      r.nickname ?? r.nick ?? "",
      r.name ?? "",
      r.status ?? "",
      r.waiting_position ?? "",
      r.seat_status ?? r.seat ?? "",
      r.created_at ?? r.registered_at ?? ""
    ].map(csvValue).join(","));
  });

  const safeTitle = String(tournamentTitle || "").trim().replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80);
  const fname = safeTitle ? `tournament_${tournamentId}_${safeTitle}_registrations.csv` : `tournament_${tournamentId}_registrations.csv`;
  downloadTextFile(fname, lines.join("\n"), "text/csv;charset=utf-8");
}


/* -------------------- AUTH -------------------- */
function setAuthBadge(ok) {
  const b = els("#authBadge");
  if (!b) return;
  if (ok) {
    b.textContent = "Вход выполнен";
    b.style.borderColor = "rgba(71,209,140,0.35)";
    b.style.color = "var(--ok)";
  } else {
    b.textContent = "Не авторизован";
    b.style.borderColor = "rgba(255,107,107,0.35)";
    b.style.color = "var(--danger)";
  }
}

async function checkAuth() {
  try {
    const r = await apiFetch(API.auth);
    return !!(r && r.authenticated);
  } catch {
    return false;
  }
}

async function initAuthUI() {
  const ok = await checkAuth();
  setAuthBadge(ok);

  if (ok) {
    hide(els("#loginView"));
    show(els("#appView"));
    show(els("#logoutBtn"));
    await bootApp();
  } else {
    show(els("#loginView"));
    hide(els("#appView"));
    hide(els("#logoutBtn"));
  }
}

if (els("#loginForm")) {
  els("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    hide(els("#loginError"));
    const pass = els("#passwordInput")?.value?.trim() || "";
    if (!pass) return;

    try {
      await apiFetch(API.login, { method: "POST", body: JSON.stringify({ password: pass }) });
      if (els("#passwordInput")) els("#passwordInput").value = "";
      await initAuthUI();
    } catch (err) {
      const le = els("#loginError");
      if (le) { le.textContent = "Ошибка входа: " + err.message; show(le); }
    }
  });
}

if (els("#logoutBtn")) {
  els("#logoutBtn").addEventListener("click", async () => {
    try { await apiFetch(API.login + "?action=logout", { method: "POST" }); } catch { }
    await initAuthUI();
  });
}

/* -------------------- TABS -------------------- */
function switchTab(tab) {
  elsa(".tab").forEach(b => b.classList.remove("active"));
  const btn = elsa(".tab").find(b => b.dataset.tab === tab);
  if (btn) btn.classList.add("active");

  ["tournaments", "players", "registrations"].forEach((t) => {
    const pane = els(`#tab-${t}`);
    if (t === tab) show(pane); else hide(pane);
  });
}

elsa(".tab").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

/* -------------------- BOOT -------------------- */
let playersCache = [];
let playersMap = new Map();

async function bootApp() {
  await Promise.allSettled([loadTournaments(), loadPlayers()]);
  await fillRegTournamentSelect();
}

/* -------------------- Функция пересчета всех игроков -------------------- */
async function recalcAllPlayers() {
  const msg = els("#playersMsg");
  if (msg) msg.textContent = "Пересчет...";
  
  try {
    const players = await apiFetch(API.players);
    let updated = 0;
    
    for (const player of players) {
      // Получаем все результаты игрока
      const results = await apiFetch(`${API.results}?player_id=${player.id}`);
      
      const totalPoints = results.reduce((sum, r) => sum + (r.points || 0), 0);
      const totalBounty = results.reduce((sum, r) => sum + (r.bounty || 0), 0);
      const tournamentsCount = results.length;
      
      // Обновляем игрока
      await apiFetch(API.players, {
        method: "PUT",
        body: JSON.stringify({
          id: player.id,
          points: totalPoints,
          bounty: totalBounty
        })
      });
      
      updated++;
    }
    
    if (msg) msg.textContent = `Пересчитано ${updated} игроков ✅`;
    await loadPlayers();
  } catch (e) {
    if (msg) msg.textContent = "Ошибка: " + e.message;
  }
}

/* -------------------- TOURNAMENTS -------------------- */
if (els("#reloadTournaments")) {
  els("#reloadTournaments").addEventListener("click", loadTournaments);
}

if (els("#createTournamentBtn")) {
  els("#createTournamentBtn").addEventListener("click", async () => {
    const msg = els("#tCreateMsg");
    if (msg) msg.textContent = "";
    try {
      const payload = {
        title: els("#tNewTitle")?.value?.trim(),
        series: els("#tNewSeries")?.value?.trim() || "Основной",
        date: els("#tNewDate")?.value,
        time: els("#tNewTime")?.value || null,
        seats: Number(els("#tNewSeats")?.value || 0),
        max_players: Number(els("#tNewMax")?.value || 0),
        rules: els("#tNewRules")?.value || null,
        description: els("#tNewDesc")?.value || null,
        status: els("#tNewStatus")?.value || "upcoming",
      };
      if (!payload.title || !payload.date) throw new Error("Нужны: название и дата");

      await apiFetch(API.tournaments, { method: "POST", body: JSON.stringify(payload) });

      if (els("#tNewTitle")) els("#tNewTitle").value = "";
      if (msg) msg.textContent = "Создано ✅";
      await loadTournaments();
      await fillRegTournamentSelect();
    } catch (e) {
      if (msg) msg.textContent = "Ошибка: " + e.message;
    }
  });
}

function selectOpt(current, value) {
  const sel = (String(current || "") === value) ? "selected" : "";
  return `<option value="${value}" ${sel}>${value}</option>`;
}

function readRowInputs(tr) {
  const out = {};
  tr.querySelectorAll("[data-k]").forEach((el) => {
    out[el.dataset.k] = el.value;
  });
  return out;
}

async function loadTournaments() {
  const tbody = els("#tournamentsTable tbody");
  const msg = els("#tournamentsMsg");
  if (msg) msg.textContent = "Загрузка…";
  if (tbody) tbody.innerHTML = "";

  try {
    const list = await apiFetch(API.tournaments);
    if (msg) msg.textContent = `Найдено: ${list.length}`;

    if (!tbody) return;

    for (const t of list) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${t.id}</td>
        <td><input data-k="title" value="${escapeHtml(t.title || "")}"></td>
        <td><input data-k="series" value="${escapeHtml(t.series || "")}"></td>
        <td><input data-k="date" type="date" value="${escapeHtml(t.date || "")}"></td>
        <td><input data-k="time" type="time" value="${escapeHtml((t.time || "").slice(0, 5))}"></td>
        <td><input data-k="seats" type="number" min="0" value="${Number(t.seats || 0)}"></td>
        <td><input data-k="max_players" type="number" min="0" value="${Number(t.max_players || 0)}"></td>
        <td>
          <select data-k="status">
            ${selectOpt(t.status, "upcoming")}
            ${selectOpt(t.status, "active")}
            ${selectOpt(t.status, "completed")}
          </select>
        </td>
        <td>${Number(t.registeredCount || 0)}</td>
        <td class="actions"></td>
      `;

      const actions = tr.querySelector(".actions");

      const openBtn = mkBtn("Открыть", "btn");
      openBtn.addEventListener("click", async () => {
        switchTab("registrations");
        const sel = els("#regTournamentSelect");
        if (sel) sel.value = String(t.id);
        await loadRegistrationsForSelected();
      });

      const saveBtn = mkBtn("Сохранить", "btn btn-ok");
      saveBtn.addEventListener("click", async () => {
        saveBtn.disabled = true;
        try {
          const payload = readRowInputs(tr);
          payload.id = t.id;
          payload.seats = Number(payload.seats || 0);
          payload.max_players = Number(payload.max_players || 0);
          await apiFetch(API.tournaments, { method: "PUT", body: JSON.stringify(payload) });
          if (msg) msg.textContent = `Турнир #${t.id} сохранён ✅`;
          await fillRegTournamentSelect();
        } catch (e) {
          if (msg) msg.textContent = `Ошибка сохранения #${t.id}: ${e.message}`;
        } finally {
          saveBtn.disabled = false;
        }
      });

      const delBtn = mkBtn("Удалить", "btn btn-danger");
      delBtn.addEventListener("click", async () => {
        if (!confirm(`Удалить турнир #${t.id}?`)) return;
        delBtn.disabled = true;
        try {
          await apiFetch(API.tournaments + "?id=" + encodeURIComponent(t.id), { method: "DELETE" });
          if (msg) msg.textContent = `Турнир #${t.id} удалён ✅`;
          await loadTournaments();
          await fillRegTournamentSelect();
        } catch (e) {
          if (msg) msg.textContent = `Ошибка удаления #${t.id}: ${e.message}`;
        } finally {
          delBtn.disabled = false;
        }
      });


      const exportBtn = mkBtn("Скачать список", "btn");
      exportBtn.addEventListener("click", async () => {
        exportBtn.disabled = true;
        try {
          await downloadTournamentRegistrationsCSV(t.id, t.title || "");
          if (msg) msg.textContent = `Список участников турнира #${t.id} скачан ✅`;
        } catch (e) {
          if (msg) msg.textContent = `Ошибка выгрузки #${t.id}: ${e.message}`;
        } finally {
          exportBtn.disabled = false;
        }
      });

      actions.append(openBtn, exportBtn, saveBtn, delBtn);

      tbody.appendChild(tr);
    }
  } catch (e) {
    if (msg) msg.textContent = "Ошибка: " + e.message;
  }
}

/* -------------------- PLAYERS -------------------- */
if (els("#reloadPlayers")) {
  els("#reloadPlayers").addEventListener("click", loadPlayers);
}

// Добавляем кнопку пересчета
if (els("#recalcAllBtn")) {
  els("#recalcAllBtn").addEventListener("click", recalcAllPlayers);
}

if (els("#playersSearch")) {
  els("#playersSearch").addEventListener("input", () => renderPlayers(playersCache));
}

async function loadPlayers() {
  const msg = els("#playersMsg");
  if (msg) msg.textContent = "Загрузка…";
  try {
    const list = await apiFetch(API.players);
    playersCache = Array.isArray(list) ? list : [];
    playersMap = new Map(playersCache.map(p => [String(p.id), p]));
    renderPlayers(playersCache);
    if (msg) msg.textContent = `Найдено: ${playersCache.length}`;
  } catch (e) {
    if (msg) msg.textContent = "Ошибка: " + e.message;
  }
}

function renderPlayers(list) {
  const q = (els("#playersSearch")?.value || "").trim().toLowerCase();
  const filtered = !q ? list : list.filter(p =>
    String(p.id).includes(q) ||
    String(p.telegram_id || "").toLowerCase().includes(q) ||
    String(p.username || p.tg_username || "").toLowerCase().includes(q) ||
    String(p.nickname || "").toLowerCase().includes(q) ||
    String(p.name || "").toLowerCase().includes(q)
  );

  const tbody = els("#playersTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  for (const p of filtered) {
    const tr = document.createElement("tr");
    
    // Добавляем звездочку для игроков с фиксированным номером
    const fixedNumberBadge = p.fixed_number ? ` <span style="color:var(--ok); font-size:11px;">★</span>` : '';
    
    tr.innerHTML = `
      <td>${p.id}${fixedNumberBadge}</td>
      <td>${escapeHtml(p.telegram_id ?? "")}</td>
      <td>${escapeHtml(p.username ?? p.tg_username ?? "")}</td>
      <td><input data-k="nickname" value="${escapeHtml(p.nickname || "")}"></td>
      <td><input data-k="points" type="number" value="${Number(p.points || 0)}"></td>
      <td><input data-k="bounty" type="number" value="${Number(p.bounty || 0)}"></td>
      <td>${Number(p.tournaments_played || 0)}</td>
      <td class="actions"></td>
    `;
    
    const actions = tr.querySelector(".actions");

    const saveBtn = mkBtn("Сохранить", "btn btn-ok");
    saveBtn.addEventListener("click", async () => {
      saveBtn.disabled = true;
      try {
        const payload = readRowInputs(tr);
        
        // Обновляем nickname отдельно, если он изменился
        if (payload.nickname !== p.nickname) {
          await apiFetch(API.players, {
            method: "PUT",
            body: JSON.stringify({ 
              id: p.id, 
              nickname: payload.nickname 
            })
          });
        }
        
        // Обновляем очки и баунти
        await apiFetch(API.players, {
          method: "PUT",
          body: JSON.stringify({
            id: p.id,
            points: Number(payload.points || 0),
            bounty: Number(payload.bounty || 0)
          })
        });
        
        const msg = els("#playersMsg");
        if (msg) msg.textContent = `Игрок #${p.id} сохранён ✅`;
        await loadPlayers();
      } catch (e) {
        const msg = els("#playersMsg");
        if (msg) msg.textContent = `Ошибка сохранения #${p.id}: ${e.message}`;
      } finally {
        saveBtn.disabled = false;
      }
    });

    const delBtn = mkBtn("Удалить", "btn btn-danger");
    delBtn.addEventListener("click", async () => {
      if (!confirm(`Удалить игрока #${p.id}? Это удалит игрока и может сломать историю регистраций.`)) return;
      delBtn.disabled = true;
      try {
        await apiFetch(`${API.players}?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
        const msg = els("#playersMsg");
        if (msg) msg.textContent = `Игрок #${p.id} удалён ✅`;
        await loadPlayers();
      } catch (e) {
        const msg = els("#playersMsg");
        if (msg) msg.textContent = `Ошибка удаления #${p.id}: ${e.message}`;
      } finally {
        delBtn.disabled = false;
      }
    });

    actions.append(saveBtn);
    actions.append(delBtn);
    tbody.appendChild(tr);
  }
}

/* -------------------- REGISTRATIONS + RESULTS -------------------- */
if (els("#reloadRegs")) {
  els("#reloadRegs").addEventListener("click", loadRegistrationsForSelected);
}
if (els("#saveAllResults")) {
  els("#saveAllResults").addEventListener("click", saveAllResults);
}

// Функция автоматического распределения мест по очкам
function autoPlaces() {
  const rows = elsa("#regsMainTable tbody tr");
  if (!rows.length) return;

  // Получаем все строки с очками
  const rowsWithPoints = [];
  for (let i = 0; i < rows.length; i++) {
    const tr = rows[i];
    const pointsInput = tr.querySelector('[data-res="points"]');
    const points = pointsInput ? Number(pointsInput.value || 0) : 0;
    rowsWithPoints.push({ tr: tr, points: points });
  }

  // Сортируем по очкам (от большего к меньшему)
  rowsWithPoints.sort(function(a, b) {
    return b.points - a.points;
  });

  // Расставляем места
  for (let i = 0; i < rowsWithPoints.length; i++) {
    const item = rowsWithPoints[i];
    const placeInput = item.tr.querySelector('[data-res="place"]');
    if (placeInput) {
      placeInput.value = String(i + 1);
    }
  }
}

async function fillRegTournamentSelect() {
  const sel = els("#regTournamentSelect");
  if (!sel) return;
  sel.innerHTML = "";
  try {
    const list = await apiFetch(API.tournaments);
    for (const t of list) {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = `#${t.id} — ${t.title} (${formatDateDMY(t.date)})`;
      sel.appendChild(opt);
    }
    sel.onchange = loadRegistrationsForSelected;
    if (sel.value) await loadRegistrationsForSelected();
  } catch {
    // ignore
  }
}

async function loadRegistrationsForSelected() {
  const tid = els("#regTournamentSelect")?.value;
  if (!tid) return;

  const msg = els("#regsMsg");
  if (msg) msg.textContent = "Загрузка…";

  const mainBody = els("#regsMainTable tbody");
  const waitBody = els("#regsWaitTable tbody");
  if (mainBody) mainBody.innerHTML = "";
  if (waitBody) waitBody.innerHTML = "";

  try {
    const regs = await apiFetch(API.registrations + "?tournament_id=" + encodeURIComponent(tid));
    const results = await apiFetch(API.results + "?tournament_id=" + encodeURIComponent(tid));
    
    const rMap = new Map();
    if (Array.isArray(results)) {
      for (const x of results) {
        rMap.set(String(x.player_id), x);
      }
    }

    const main = [];
    const wait = [];
    
    if (Array.isArray(regs)) {
      for (const r of regs) {
        if (r.waiting_position === null) {
          main.push(r);
        } else {
          wait.push(r);
        }
      }
    }

    // Сортируем лист ожидания
    wait.sort(function(a, b) {
      return (a.waiting_position || 0) - (b.waiting_position || 0);
    });

    if (msg) msg.textContent = `Основной: ${main.length} | Ожидание: ${wait.length}`;

    // Создаем массив для сортировки по очкам
    const mainWithPoints = [];

    for (const r of main) {
      const res = rMap.get(String(r.player_id)) || {};
      mainWithPoints.push({
        reg: r,
        res: res,
        points: Number(res.points || 0)
      });
    }

    // Сортируем по очкам (от большего к меньшему)
    mainWithPoints.sort(function(a, b) {
      return b.points - a.points;
    });

    // Отображаем отсортированный список
    for (let i = 0; i < mainWithPoints.length; i++) {
      const item = mainWithPoints[i];
      const r = item.reg;
      const res = item.res;

      const tr = document.createElement("tr");
      tr.dataset.playerId = String(r.player_id);

      tr.innerHTML = `
        <td>${r.id}</td>
        <td>${escapeHtml(r.nickname || r.name || "")} <span class="muted">(#${r.player_id})</span></td>
        <td>${escapeHtml(r.registered_at || r.created_at || "")}</td>
        <td><input data-res="place" type="number" min="1" value="${i + 1}" style="width:60px;" readonly></td>
        <td><input data-res="points" type="number" value="${Number(res.points || 0)}" style="width:70px;" class="points-input"></td>
        <td><input data-res="bounty" type="number" value="${Number(res.bounty || 0)}" style="width:70px;"></td>
        <td class="actions" style="white-space:nowrap;"></td>
      `;

      // Добавляем обработчик для автоматического пересчета мест при изменении очков
      const pointsInput = tr.querySelector('.points-input');
      pointsInput.addEventListener('input', function() {
        autoPlaces();
      });

      const actions = tr.querySelector(".actions");

      const saveBtn = mkBtn("💾", "btn btn-ok");
      saveBtn.title = "Сохранить результат";
      saveBtn.style.padding = "6px 10px";
      saveBtn.addEventListener("click", async () => {
        saveBtn.disabled = true;
        try {
          await saveRowResult(tid, tr);
          if (msg) msg.textContent = `Сохранено ✅ игрок #${r.player_id}`;
          await loadPlayers();
        } catch (e) {
          if (msg) msg.textContent = `Ошибка сохранения #${r.player_id}: ${e.message}`;
        } finally {
          saveBtn.disabled = false;
        }
      });

      const delBtn = mkBtn("✕", "btn btn-danger");
      delBtn.title = "Снять с турнира";
      delBtn.style.padding = "6px 10px";
      delBtn.addEventListener("click", async () => {
        if (!confirm(`Снять игрока #${r.player_id} с турнира #${tid}?`)) return;
        delBtn.disabled = true;
        try {
          await apiFetch(API.registrations, {
            method: "DELETE",
            body: JSON.stringify({ player_id: r.player_id, tournament_id: Number(tid) })
          });
          if (msg) msg.textContent = "Снято ✅";
          await loadRegistrationsForSelected();
          await loadTournaments();
        } catch (e) {
          if (msg) msg.textContent = "Ошибка: " + e.message;
        } finally {
          delBtn.disabled = false;
        }
      });

      actions.append(saveBtn, delBtn);
      if (mainBody) mainBody.appendChild(tr);
    }

    // Отображаем лист ожидания
    for (const r of wait) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${r.id}</td>
        <td>${r.waiting_position}</td>
        <td>${escapeHtml(r.nickname || r.name || "")} <span class="muted">(#${r.player_id})</span></td>
        <td class="actions"></td>
      `;
      const actions = tr.querySelector(".actions");

      const promoteBtn = mkBtn("↑", "btn btn-ok");
      promoteBtn.title = "Поднять в основной список";
      promoteBtn.style.padding = "6px 10px";
      promoteBtn.addEventListener("click", async () => {
        if (!confirm(`Поднять из ожидания регистрацию #${r.id}?`)) return;
        promoteBtn.disabled = true;
        try {
          await apiFetch(API.registrations, {
            method: "PUT",
            body: JSON.stringify({ action: "promote", id: r.id })
          });
          if (msg) msg.textContent = "Поднято ✅";
          await loadRegistrationsForSelected();
          await loadTournaments();
        } catch (e) {
          if (msg) msg.textContent = "Ошибка: " + e.message;
        } finally {
          promoteBtn.disabled = false;
        }
      });

      const delBtn = mkBtn("✕", "btn btn-danger");
      delBtn.title = "Удалить из очереди";
      delBtn.style.padding = "6px 10px";
      delBtn.addEventListener("click", async () => {
        if (!confirm(`Удалить из очереди игрока #${r.player_id} на турнире #${tid}?`)) return;
        delBtn.disabled = true;
        try {
          await apiFetch(API.registrations, {
            method: "DELETE",
            body: JSON.stringify({ player_id: r.player_id, tournament_id: Number(tid) })
          });
          if (msg) msg.textContent = "Удалено ✅";
          await loadRegistrationsForSelected();
          await loadTournaments();
        } catch (e) {
          if (msg) msg.textContent = "Ошибка: " + e.message;
        } finally {
          delBtn.disabled = false;
        }
      });

      actions.append(promoteBtn, delBtn);
      if (waitBody) waitBody.appendChild(tr);
    }

  } catch (e) {
    if (msg) msg.textContent = "Ошибка: " + e.message;
  }
}

async function saveRowResult(tid, tr) {
  const playerId = Number(tr.dataset.playerId);
  const placeRaw = tr.querySelector('[data-res="place"]').value;
  const place = placeRaw === "" ? null : Number(placeRaw);
  const points = Number(tr.querySelector('[data-res="points"]').value || 0);
  const bounty = Number(tr.querySelector('[data-res="bounty"]').value || 0);

  await apiFetch(API.results, {
    method: "POST",
    body: JSON.stringify({
      tournament_id: Number(tid),
      player_id: playerId,
      place: place,
      points: points,
      bounty: bounty
    })
  });
}

async function saveAllResults() {
  const tid = els("#regTournamentSelect")?.value;
  const msg = els("#regsMsg");
  const rows = elsa("#regsMainTable tbody tr");
  if (!tid || !rows.length) return;

  if (msg) msg.textContent = "Сохранение результатов…";

  let ok = 0;
  let fail = 0;
  
  for (const tr of rows) {
    try {
      await saveRowResult(tid, tr);
      ok++;
    } catch {
      fail++;
    }
  }

  await loadPlayers();

  if (msg) msg.textContent = `Готово ✅ Успешно: ${ok}, ошибки: ${fail}. Общий рейтинг пересчитан.`;
}

// Initialize
document.addEventListener("DOMContentLoaded", initAuthUI);

// expose for inline onclick (if needed)
window.downloadTournamentRegistrationsCSV = downloadTournamentRegistrationsCSV;