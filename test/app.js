const API_BASE = new URL('./api/', window.location.href).toString();
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const safeText = (el, v) => { if (el) el.textContent = (v == null ? "—" : String(v)); };

  const fmt = {
    title(t){ return t?.title ?? t?.name ?? t?.event_name ?? "—"; },
    city(t){ return t?.city ?? t?.town ?? t?.place_city ?? "—"; },
    location(t){ return "Кожевенная линия, 30, Лофт Brosko"; },
    date(t){ return t?.date ?? t?.day ?? t?.event_date ?? ""; },
    time(t){ return t?.time ?? t?.event_time ?? ""; },
    dateTime(t){
      const d = fmt.date(t), tm = fmt.time(t);
      if (d && tm) return `${d} / ${tm}`;
      return d || tm || "—";
    },
    seats(t){
      const v = t?.seats ?? t?.max_players ?? t?.maxPlayers ?? t?.totalSeats ?? t?.capacity ?? 0;
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    },
    rules(t){ return t?.rules ?? t?.description ?? t?.info ?? "—"; },
    series(t){ return t?.series ?? t?.series_name ?? t?.season ?? t?.group ?? "Основной"; }
  };

  class App {
    constructor() {
      this.dm = null;
      this.tg = window.Telegram?.WebApp || null;

      this.currentPage = "main";
      this.prevPage = "main";
      this.currentTournament = null;

      this.user = null;
      this.player = null;
      this.authMode = 'guest';

      this.series = "Глобальный";
      this.seriesList = ["Глобальный"];

      this.ratingSeries = "Глобальный";
      this.ratingSeriesList = ["Глобальный"];

      this.ratingMode = "points";
      this.ratingSearchQuery = "";
      this.ratingSortField = "points";
      this.ratingSortDirection = "desc";

      this.tournamentFilter = "all";
      this.selectedDate = null;
      this.calendarDate = new Date();
      this.calendarTournaments = [];

      this.pages = {
        main: $("page-main"),
        tournaments: $("page-tournaments"),
        profile: $("page-profile"),
        tournament: $("page-tournament"),
        rating: $("page-rating"),
      };

      console.log("Pages found:", Object.keys(this.pages).map(k => `${k}: ${!!this.pages[k]}`));

      this.dockBtns = $$(".dock__i");
      console.log("Dock buttons found:", this.dockBtns.length);

      this.searchTimeout = null;
      this._toastT = null;
      this.isRequestingSeat = false;
    }

    async init() {
      console.log("App initializing...");
      this.dm = new window.DataManager();

      this.initTelegram();
      this.bindUI();
      this.bindAuthUI();

      await this.dm.loadData();
      console.log("Data loaded:", this.dm);

      this.calendarTournaments = this.dm.tournaments || [];

      await this.resolvePlayer();

      const consentNeeded = await this.ensureConsentFlow();

      if (!consentNeeded) {
        this.buildSeriesFromData();
        this.buildRatingSeriesFromData();
        this.renderAll();
      }

      setInterval(async () => {
        try {
          await this.dm.loadData();
          this.calendarTournaments = this.dm.tournaments || [];
          this.buildSeriesFromData();
          this.buildRatingSeriesFromData();
          this.renderAll();
        } catch (e) {
          console.error("Auto refresh error:", e);
        }
      }, 30000);
    }

    initTelegram() {
      if (!this.tg) return;
      try { this.tg.ready(); this.tg.expand(); } catch {}
      try { this.user = this.tg.initDataUnsafe?.user || null; } catch { this.user = null; }
      console.log("Telegram user:", this.user);
    }

    async resolvePlayer() {
      const tgId = this.user?.id;
      let p = null;

      if (this.dm) {
        try {
          const session = await this.dm.getEmailSession();
          if (session?.authenticated && session?.player?.id) {
            p = session.player;
            this.authMode = 'email';
            console.log("Player resolved from email session:", p);
          }
        } catch (e) {
          console.error('Error fetching email session:', e);
        }
      }

      if (!p && tgId && this.dm) {
        try {
          const response = await fetch(API_BASE + 'players.php?telegram_id=' + encodeURIComponent(tgId), { credentials: 'include' });
          const data = await response.json();
          if (data && data.id) {
            p = data;
            this.authMode = 'telegram';
            console.log("Player found by Telegram ID:", p);
          }
        } catch (e) {
          console.error('Error fetching player by Telegram ID:', e);
        }
      }

      if (p) {
        this.player = p;
        safeText($("profileName"), p.nickname || p.name || "—");
        console.log("Player resolved (existing):", this.player);
        return;
      }

      const name =
        (this.user?.first_name || "").trim() ||
        (this.user?.username ? `@${this.user.username}` : "Игрок");

      this.authMode = 'guest';
      p = { 
        id: 'temp_' + Date.now(),
        telegram_id: tgId || null, 
        name: name, 
        nickname: name, 
        points: 0, 
        bounty: 0,
        tournaments_played: 0,
        isTemp: true
      };

      this.player = p;
      safeText($("profileName"), p.nickname || p.name || "—");
      console.log("Player resolved (temporary):", this.player);
    }

    buildSeriesFromData() {
      const ts = Array.isArray(this.dm.tournaments) ? this.dm.tournaments : [];
      const series = new Set();
      ts.forEach((t) => {
        const s = fmt.series(t);
        if (s) series.add(String(s));
      });
      this.seriesList = ["Глобальный", ...Array.from(series).sort()];
      if (!this.seriesList.includes(this.series)) this.series = "Глобальный";
      safeText($("seriesLabel"), this.series);
    }

    buildRatingSeriesFromData() {
      const ts = Array.isArray(this.dm.tournaments) ? this.dm.tournaments : [];
      const series = new Set();
      ts.forEach((t) => {
        const s = fmt.series(t);
        if (s) series.add(String(s));
      });
      this.ratingSeriesList = ["Глобальный", ...Array.from(series).sort()];
      if (!this.ratingSeriesList.includes(this.ratingSeries)) this.ratingSeries = "Глобальный";
      safeText($("ratingSeriesLabel"), this.ratingSeries);
    }

    bindUI() {
      console.log("Binding UI...");

      this.dockBtns.forEach((b, index) => {
        const page = b.getAttribute("data-page");
        console.log(`Dock button ${index}: page=${page}`);

        b.addEventListener("click", (e) => {
          e.preventDefault();
          const pageAttr = b.getAttribute("data-page");
          console.log(`Dock button clicked: ${pageAttr}`);
          if (pageAttr) this.showPage(pageAttr);
        });
      });

      const brandBtn = $("brandHomeBtn");
      if (brandBtn) {
        brandBtn.addEventListener("click", (e) => {
          e.preventDefault();
          console.log("Brand home clicked");
          this.showPage("main");
        });
      }

      const nextCard = $("nextTournamentCard");
      if (nextCard) {
        nextCard.addEventListener("click", (e) => {
          e.preventDefault();
          console.log("Next tournament card clicked");
          const t = this.getNextTournament();
          if (t) this.openTournament(t);
        });
      }

      const ratingBtn = $("openFullRatingBtn");
      if (ratingBtn) {
        ratingBtn.addEventListener("click", (e) => {
          e.preventDefault();
          console.log("Open full rating clicked");
          this.showPage("rating");
        });
      }

      const ratingSeriesBtn = $("ratingSeriesBtn");
      if (ratingSeriesBtn) {
        ratingSeriesBtn.addEventListener("click", (e) => {
          e.preventDefault();
          this.openSheet("Сезон (рейтинг)", this.ratingSeriesList, this.ratingSeries, (v) => {
            this.ratingSeries = v;
            safeText($("ratingSeriesLabel"), v);
            this.renderRating();
          });
        });
      }

      const ratingSearch = $("ratingSearchInput");
      if (ratingSearch) {
        ratingSearch.addEventListener("input", (e) => {
          this.ratingSearchQuery = e.target.value.toLowerCase().trim();
          clearTimeout(this.searchTimeout);
          this.searchTimeout = setTimeout(() => this.renderRating(), 300);
        });
      }

      const sortBounty = $("sortBounty");
      const sortPoints = $("sortPoints");

      if (sortBounty) {
        sortBounty.addEventListener("click", (e) => {
          e.preventDefault();
          if (this.ratingSortField === "bounty") {
            this.ratingSortDirection = this.ratingSortDirection === "asc" ? "desc" : "asc";
          } else {
            this.ratingSortField = "bounty";
            this.ratingSortDirection = "desc";
          }
          this.renderRating();
        });
      }

      if (sortPoints) {
        sortPoints.addEventListener("click", (e) => {
          e.preventDefault();
          if (this.ratingSortField === "points") {
            this.ratingSortDirection = this.ratingSortDirection === "asc" ? "desc" : "asc";
          } else {
            this.ratingSortField = "points";
            this.ratingSortDirection = "desc";
          }
          this.renderRating();
        });
      }

      const backTournament = $("backFromTournament");
      if (backTournament) {
        backTournament.addEventListener("click", (e) => {
          e.preventDefault();
          console.log("Back from tournament");
          this.showPage(this.prevPage || "main");
        });
      }

      const backRating = $("backFromRating");
      if (backRating) {
        backRating.addEventListener("click", (e) => {
          e.preventDefault();
          console.log("Back from rating");
          this.showPage("main");
        });
      }

      const qnaBtn = $("qnaBtn");
      if (qnaBtn) {
        qnaBtn.addEventListener("click", (e) => {
          e.preventDefault();
          this.openQna();
        });
      }

      const supportBtn = $("supportBtn");
      if (supportBtn) {
        supportBtn.addEventListener("click", (e) => {
          e.preventDefault();
          window.open("https://t.me/raiseclubsupport", "_blank");
        });
      }

      const aboutBtn = $("aboutBtn");
      if (aboutBtn) {
        aboutBtn.addEventListener("click", (e) => {
          e.preventDefault();
          this.openAbout();
        });
      }

      const actionBtn = $("tViewActionBtn");
      if (actionBtn) {
        actionBtn.addEventListener("click", (e) => {
          e.preventDefault();
          this.onTournamentAction();
        });
      }

      // ИСПРАВЛЕННЫЙ ОБРАБОТЧИК для смены ника с проверкой уникальности
      const nickSave = $("profileNickSave");
      const nickInput = $("profileNickInput");

      if (nickSave && nickInput) {
        nickSave.addEventListener("click", async (e) => {
          e.preventDefault();

          const v = String(nickInput.value || "").trim();
          if (!v) {
            this.toast("Введите ник");
            return;
          }

          if (!this.player || this.player.isTemp) {
            this.toast("Сначала примите соглашение");
            return;
          }

          // Проверяем, не менял ли уже ник
          if (this.player.nickname_changed) {
            this.toast("Ник можно изменить только один раз");
            return;
          }

          // Проверяем, не совпадает ли с текущим
          if (v === this.player.nickname) {
            this.toast("Это ваш текущий ник");
            return;
          }

          try {
            nickSave.disabled = true;
            nickSave.textContent = "…";

            console.log('Sending nickname update:', { id: this.player.id, nickname: v });

            const res = await this.dm.updatePlayerNickname(this.player.id, v);
            
            console.log('Update result:', res);
            
            if (!res) {
              throw new Error("Не удалось изменить ник");
            }

            // Обновляем данные
            await this.dm.loadData();
            const refreshed = this.dm.findPlayerById(this.player.id);
            if (refreshed) {
              this.player = refreshed;
            } else {
              this.player.nickname = v;
              this.player.name = v;
              this.player.nickname_changed = true;
            }

            this.renderProfile();
            this.renderMain();
            this.renderRating();
            this.toast("Ник сохранен");
            
          } catch (err) {
            console.error('Error saving nickname:', err);
            // Проверяем разные варианты ошибок
            if (err.message && (
                err.message.includes('Duplicate') || 
                err.message.includes('1062') ||
                err.message.includes('занят') ||
                err.message.includes('already exists')
            )) {
              this.toast("❌ Этот ник уже занят другим игроком");
            } else {
              this.toast(err?.message || "Не удалось изменить ник");
            }
          } finally {
            nickSave.disabled = false;
            nickSave.textContent = "Сохранить";
          }
        });
      }

      const seriesBtn = $("seriesBtn");
      if (seriesBtn) {
        seriesBtn.addEventListener("click", (e) => {
          e.preventDefault();
          this.openSheet("Сезон", this.seriesList, this.series, (v) => {
            this.series = v;
            safeText($("seriesLabel"), v);
            this.renderTournaments();
          });
        });
      }

      const filterAll = $("filterAll");
      const filterUpcoming = $("filterUpcoming");
      const filterCompleted = $("filterCompleted");

      if (filterAll) {
        filterAll.addEventListener("click", (e) => {
          e.preventDefault();
          this.tournamentFilter = "all";
          this.selectedDate = null;
          this.updateTournamentFilters();
          this.renderTournaments();
          this.updateCalendar();
        });
      }

      if (filterUpcoming) {
        filterUpcoming.addEventListener("click", (e) => {
          e.preventDefault();
          this.tournamentFilter = "upcoming";
          this.selectedDate = null;
          this.updateTournamentFilters();
          this.renderTournaments();
          this.updateCalendar();
        });
      }

      if (filterCompleted) {
        filterCompleted.addEventListener("click", (e) => {
          e.preventDefault();
          this.tournamentFilter = "completed";
          this.selectedDate = null;
          this.updateTournamentFilters();
          this.renderTournaments();
          this.updateCalendar();
        });
      }

      const calendarPrev = $("calendarPrev");
      const calendarNext = $("calendarNext");

      if (calendarPrev) {
        calendarPrev.addEventListener("click", (e) => {
          e.preventDefault();
          this.calendarDate.setMonth(this.calendarDate.getMonth() - 1);
          this.updateCalendar();
        });
      }

      if (calendarNext) {
        calendarNext.addEventListener("click", (e) => {
          e.preventDefault();
          this.calendarDate.setMonth(this.calendarDate.getMonth() + 1);
          this.updateCalendar();
        });
      }

      const sheetClose = $("sheetClose");
      const overlay = $("overlay");

      if (sheetClose) {
        sheetClose.addEventListener("click", (e) => {
          e.preventDefault();
          this.closeSheet();
        });
      }

      if (overlay) {
        overlay.addEventListener("click", (e) => {
          e.preventDefault();
          this.closeSheet();
        });
      }

      console.log("UI binding complete");
    }

    // НОВЫЕ МЕТОДЫ для контроля смены ника (только 1 раз)
    nickChangeKey() {
      const pid = this.player?.id ?? "";
      return `rc_nick_changed_${pid}`;
    }

    hasNickChanged() {
      try { return localStorage.getItem(this.nickChangeKey()) === "1"; } catch { return false; }
    }

    markNickChanged() {
      try { localStorage.setItem(this.nickChangeKey(), "1"); } catch {}
    }

    applyNickChangeLockUI() {
      const nickInput = $("profileNickInput");
      const nickSave = $("profileNickSave");
      if (!nickInput || !nickSave) return;

      if (this.player && !this.player.isTemp && this.hasNickChanged()) {
        nickInput.disabled = true;
        nickSave.disabled = true;
        nickInput.placeholder = "Ник уже изменён";
      } else {
        nickInput.disabled = false;
        nickSave.disabled = false;
      }
    }

    updateTournamentFilters() {
      const filterAll = $("filterAll");
      const filterUpcoming = $("filterUpcoming");
      const filterCompleted = $("filterCompleted");

      [filterAll, filterUpcoming, filterCompleted].forEach(el => {
        if (el) el.classList.remove("active");
      });

      if (this.tournamentFilter === "all" && filterAll) filterAll.classList.add("active");
      if (this.tournamentFilter === "upcoming" && filterUpcoming) filterUpcoming.classList.add("active");
      if (this.tournamentFilter === "completed" && filterCompleted) filterCompleted.classList.add("active");
    }

    showPage(page) {
      console.log(`Showing page: ${page}, previous: ${this.currentPage}`);

      if (page !== "tournament") this.prevPage = this.currentPage;

      Object.entries(this.pages).forEach(([k, el]) => {
        if (!el) {
          console.warn(`Page element missing: ${k}`);
          return;
        }
        el.classList.toggle("page--active", k === page);
        console.log(`Page ${k}: ${el.classList.contains("page--active") ? "active" : "hidden"}`);
      });

      this.dockBtns.forEach((b) => {
        const p = b.getAttribute("data-page");
        b.classList.toggle("dock__i--on", p === page);
      });

      this.currentPage = page;

      if (page === "main") {
        console.log("Rendering main page");
        this.renderMain();
      }
      if (page === "tournaments") {
        console.log("Rendering tournaments page");
        this.renderTournaments();
        this.updateCalendar();
      }
      if (page === "profile") {
        console.log("Rendering profile page");
        this.renderProfile();
      }
      if (page === "tournament") {
        console.log("Rendering tournament page");
        this.renderTournament();
      }
      if (page === "rating") {
        console.log("Rendering rating page");
        this.renderRating();
      }
    }

    async openTournament(t) {
      console.log("Opening tournament:", t);
      this.currentTournament = t;
      this.showPage("tournament");
    }

    getUpcomingList() {
      const ts = Array.isArray(this.dm.tournaments) ? this.dm.tournaments : [];
      return ts.filter((t) => {
        const st = String(t?.status || "upcoming").toLowerCase();
        return st === "upcoming" || st === "active";
      }).sort((a, b) => {
        const da = this.parseDate(fmt.date(a), fmt.time(a));
        const db = this.parseDate(fmt.date(b), fmt.time(b));
        return da - db;
      });
    }

    getCompletedList() {
      const ts = Array.isArray(this.dm.tournaments) ? this.dm.tournaments : [];
      return ts.filter((t) => {
        const st = String(t?.status || "upcoming").toLowerCase();
        return st === "completed";
      }).sort((a, b) => {
        const da = this.parseDate(fmt.date(a), fmt.time(a));
        const db = this.parseDate(fmt.date(b), fmt.time(b));
        return db - da;
      });
    }

    getAllTournamentsList() {
      const ts = Array.isArray(this.dm.tournaments) ? this.dm.tournaments : [];
      return ts.sort((a, b) => {
        const da = this.parseDate(fmt.date(a), fmt.time(a));
        const db = this.parseDate(fmt.date(b), fmt.time(b));
        return db - da;
      });
    }

    getNextTournament() {
      const list = this.getUpcomingList();
      return list[0] || null;
    }

    getTournamentRegs(tid) {
      const regs = Array.isArray(this.dm.registrations) ? this.dm.registrations : [];
      return regs.filter((r) => String(r.tournament_id) === String(tid));
    }

    getRegisteredCount(t) {
      const regs = this.getTournamentRegs(t?.id);
      const direct = t?.registeredCount ?? t?.registered_count ?? t?.registered;
      if (direct != null && Number.isFinite(Number(direct))) return Number(direct);
      return regs.filter((r) => r.waiting_position === null).length;
    }

    isPlayerRegistered(t) {
      const pid = this.player?.id;
      const tid = t?.id;
      if (!pid || !tid || this.player?.isTemp) return false;
      const regs = this.getTournamentRegs(tid);
      return regs.some((r) => 
        String(r.player_id) === String(pid) && 
        r.waiting_position === null
      );
    }

    getPlayerRegistration(tournamentId) {
      if (!this.player || !tournamentId || this.player.isTemp) return null;
      return this.dm.getPlayerRegistration ? 
        this.dm.getPlayerRegistration(this.player.id, tournamentId) : null;
    }

    parseDate(dateStr, timeStr) {
      try {
        if (!dateStr) return new Date(0);

        let date;

        // Формат DD.MM.YYYY (например, 22.02.2026)
        if (dateStr.includes('.')) {
          const parts = dateStr.split('.');
          if (parts.length === 3) {
            const day = parseInt(parts[0], 10);
            const month = parseInt(parts[1], 10) - 1;
            const year = parseInt(parts[2], 10);

            date = new Date(year, month, day, 12, 0, 0);
          } else {
            date = new Date(dateStr);
          }
        } 
        // Формат YYYY-MM-DD
        else if (dateStr.includes('-')) {
          date = new Date(dateStr + 'T12:00:00');
        }
        // Другой формат
        else {
          date = new Date(dateStr);
        }

        if (isNaN(date.getTime())) {
          console.warn('Invalid date:', dateStr);
          return new Date(0);
        }

        // Добавляем время, если есть
        if (timeStr) {
          const timeParts = timeStr.split(':');
          if (timeParts.length >= 2) {
            date.setHours(parseInt(timeParts[0], 10) || 0);
            date.setMinutes(parseInt(timeParts[1], 10) || 0);
          }
        }

        return date;
      } catch (e) {
        console.error('Date parse error:', e);
        return new Date(0);
      }
    }

    updateCalendar() {
      const calendarEl = $("calendarDates");
      if (!calendarEl) return;

      const year = this.calendarDate.getFullYear();
      const month = this.calendarDate.getMonth();

      const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 
                          'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
      const monthYearEl = $("calendarMonthYear");
      if (monthYearEl) {
        monthYearEl.textContent = `${monthNames[month]} ${year}`;
      }

      const firstDay = new Date(year, month, 1);
      const startDay = firstDay.getDay() || 7;
      const startOffset = startDay - 1;

      const lastDay = new Date(year, month + 1, 0);
      const daysInMonth = lastDay.getDate();

      const tournamentsByDate = {};
      (this.calendarTournaments || []).forEach(t => {
        const dateStr = fmt.date(t);
        if (!tournamentsByDate[dateStr]) {
          tournamentsByDate[dateStr] = [];
        }
        tournamentsByDate[dateStr].push(t);
      });

      const today = new Date();

      let html = '';
      let dayCounter = 1;

      for (let week = 0; week < 6; week++) {
        for (let day = 0; day < 7; day++) {
          const cellIndex = week * 7 + day;

          if (cellIndex < startOffset || dayCounter > daysInMonth) {
            html += '<div class="calendar-date empty"></div>';
          } else {
            const currentDate = new Date(year, month, dayCounter);
            const dateStr = currentDate.toLocaleDateString('ru-RU').split('.').reverse().join('.');
            const tournaments = tournamentsByDate[dateStr] || [];

            const hasTournaments = tournaments.length > 0;
            const isToday = currentDate.toDateString() === today.toDateString();
            const isSelected = this.selectedDate === dateStr;

            const completed = tournaments.filter(t => t.status === 'completed').length;
            const upcoming = tournaments.filter(t => t.status === 'upcoming' || t.status === 'active').length;

            let classes = 'calendar-date';
            if (hasTournaments) classes += ' has-tournaments';
            if (isToday) classes += ' today';
            if (isSelected) classes += ' selected';

            html += `<div class="${classes}" data-date="${dateStr}">`;
            html += `<span class="date-number">${dayCounter}</span>`;

            if (hasTournaments) {
              html += '<div class="tournament-indicator">';
              if (upcoming > 0) {
                for (let i = 0; i < Math.min(upcoming, 3); i++) {
                  html += '<span class="indicator-dot upcoming"></span>';
                }
              }
              if (completed > 0) {
                for (let i = 0; i < Math.min(completed, 3); i++) {
                  html += '<span class="indicator-dot completed"></span>';
                }
              }
              html += '</div>';
            }

            html += '</div>';
            dayCounter++;
          }
        }
      }

      calendarEl.innerHTML = html;

      $$('.calendar-date[data-date]').forEach(el => {
        el.addEventListener('click', (e) => {
          const date = el.dataset.date;
          this.filterTournamentsByDate(date);
        });
      });
    }

    filterTournamentsByDate(date) {
      this.selectedDate = date;
      this.tournamentFilter = 'all';
      this.series = 'Глобальный';

      this.updateTournamentFilters();
      this.renderTournaments();
      this.updateCalendar();
    }

    renderAll() {
      safeText($("seriesLabel"), this.series);
      safeText($("ratingSeriesLabel"), this.ratingSeries);
      this.renderMain();
      this.renderTournaments();
      this.renderProfile();
    }

    renderMain() {
  // Получаем список предстоящих турниров
  const upcomingList = this.getUpcomingList();
  
  // Берем первые два турнира
  const t1 = upcomingList[0] || null;
  const t2 = upcomingList[1] || null;

  // Обновляем первый турнир (как было)
  if (!t1) {
    safeText($("nextTournamentTitle"), "Турниров пока нет");
    safeText($("nextTournamentDate"), "—");
    safeText($("nextTournamentTimeChip"), "—");
    const s = $("nextTournamentStatusChip")?.querySelector("span");
    if (s) s.textContent = "—";
    this.setProgress(0, 0);
  } else {
    safeText($("nextTournamentTitle"), fmt.title(t1));
    safeText($("nextTournamentDate"), fmt.dateTime(t1));
    safeText($("nextTournamentTimeChip"), fmt.time(t1) || "—");

    const seats = fmt.seats(t1);
    const reg = this.getRegisteredCount(t1);

    const s = $("nextTournamentStatusChip")?.querySelector("span");
    if (s) s.textContent = seats ? `${reg}/${seats}` : `${reg}`;

    this.setProgress(reg, seats);
  }

  const card = $("nextTournamentCard");
  if (card && t1) card.classList.toggle("nextcard--registered", this.isPlayerRegistered(t1));

  // Обновляем второй турнир (нужно добавить новые элементы в HTML)
  const secondCard = $("secondTournamentCard");
  if (secondCard) {
    if (!t2) {
      secondCard.style.display = 'none';
    } else {
      secondCard.style.display = 'flex';
      
      safeText($("secondTournamentTitle"), fmt.title(t2));
      safeText($("secondTournamentDate"), fmt.dateTime(t2));
      safeText($("secondTournamentTimeChip"), fmt.time(t2) || "—");

      const seats = fmt.seats(t2);
      const reg = this.getRegisteredCount(t2);

      const s = $("secondTournamentStatusChip")?.querySelector("span");
      if (s) s.textContent = seats ? `${reg}/${seats}` : `${reg}`;

      this.setSecondProgress(reg, seats);
      
      secondCard.classList.toggle("nextcard--registered", this.isPlayerRegistered(t2));
      
      // Добавляем обработчик клика
      secondCard.onclick = (e) => {
        e.preventDefault();
        this.openTournament(t2);
      };
    }
  }

  this.renderTopRating();
}

// Добавьте новый метод для второго прогресс-бара
setSecondProgress(occupied, total) {
  const fill = $("secondTournamentProgressFill");
  const text = $("secondTournamentProgressText");

  const tot = Number(total) || 0;
  const occ = Math.max(0, Number(occupied) || 0);
  const pct = tot > 0 ? Math.min(100, Math.round((occ / tot) * 100)) : 0;

  if (fill) fill.style.width = `${pct}%`;
  if (text) text.textContent = `${occ} / ${tot} мест`;
}

    setProgress(occupied, total) {
      const fill = $("nextTournamentProgressFill");
      const text = $("nextTournamentProgressText");

      const tot = Number(total) || 0;
      const occ = Math.max(0, Number(occupied) || 0);
      const pct = tot > 0 ? Math.min(100, Math.round((occ / tot) * 100)) : 0;

      if (fill) fill.style.width = `${pct}%`;
      if (text) text.textContent = `${occ} / ${tot} мест`;
    }

    renderTopRating() {
      const root = $("topRatingList");
      if (!root) return;
      root.innerHTML = "";

      const players = Array.isArray(this.dm.players) ? [...this.dm.players] : [];

      players.sort((a, b) => Number(b?.points ?? 0) - Number(a?.points ?? 0));

      const top3 = players.slice(0, 3);
      if (!top3.length) {
        root.innerHTML = `<div class="txt" style="color:rgba(247,243,234,.60);font-weight:900;">Нет данных</div>`;
        return;
      }

      top3.forEach((p, idx) => {
        const nick = p.nickname || p.name || `#${p.id}`;
        const bounty = Number(p.bounty ?? 0);
        const pts = Number(p.points ?? 0);

        const row = document.createElement("div");
        row.className = "toprow";
        row.innerHTML = `
          <div class="toprow__left">
            <div class="rank">${idx + 1}</div>
            <div class="nick">${this.escape(nick)}</div>
          </div>
          <div class="toprow__right">
            <div class="koval">${bounty}</div>
            <div class="ptsval">${pts}</div>
          </div>
        `;
        row.addEventListener("click", (e) => {
          e.preventDefault();
          this.showPage("rating");
        });
        root.appendChild(row);
      });

      const playersCount = Array.isArray(this.dm.players) ? this.dm.players.length : 0;
      const tournamentsCount = Array.isArray(this.dm.tournaments) ? this.dm.tournaments.length : 0;
      safeText($("clubStatsPlayers"), playersCount);
      safeText($("clubStatsTournaments"), tournamentsCount);
    }

    renderTournaments() {
      const root = $("tournamentsList");
      if (!root) return;
      root.innerHTML = "";

      let list = [];

      if (this.tournamentFilter === "upcoming") {
        list = this.getUpcomingList();
      } else if (this.tournamentFilter === "completed") {
        list = this.getCompletedList();
      } else {
        list = this.getAllTournamentsList();
      }

      if (this.selectedDate) {
        list = list.filter(t => fmt.date(t) === this.selectedDate);
      }

      list = list.filter((t) => {
        if (this.series === "Глобальный") return true;
        return String(fmt.series(t) || "") === String(this.series);
      });

      if (!list.length) {
        const empty = document.createElement("div");
        empty.className = "card";
        empty.innerHTML = `<div class="card__h">Пусто</div><div class="txt" style="color:rgba(247,243,234,.60)">Нет турниров</div>`;
        root.appendChild(empty);
        return;
      }

      const grouped = {};
      list.forEach(t => {
        const date = fmt.date(t);
        if (!grouped[date]) grouped[date] = [];
        grouped[date].push(t);
      });

      const sortedDates = Object.keys(grouped).sort((a, b) => {
        const da = this.parseDate(a, "00:00");
        const db = this.parseDate(b, "00:00");
        return db - da;
      });

      sortedDates.forEach(date => {
        const daySection = document.createElement("div");
        daySection.className = "calendar-day";

        const dayHeader = document.createElement("div");
        dayHeader.className = "calendar-day__header";

        const dateObj = this.parseDate(date, "00:00");
        const days = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
        const dayName = days[dateObj.getDay()];

        dayHeader.innerHTML = `
          <div class="calendar-day__name">${dayName}</div>
          <div class="calendar-day__date">${date}</div>
        `;
        daySection.appendChild(dayHeader);

        grouped[date].forEach(t => {
          const seats = fmt.seats(t);
          const reg = this.getRegisteredCount(t);
          const sName = fmt.series(t);
          const isRegistered = this.isPlayerRegistered(t);
          const isCompleted = t.status === 'completed';
          const waitingCount = this.dm.getTournamentWaitingList ? 
            this.dm.getTournamentWaitingList(t.id).length : 0;

          const el = document.createElement("div");
          el.className = `tcard ${isRegistered ? 'tcard--registered' : ''} ${isCompleted ? 'tcard--completed' : ''}`;

          let statusBadge = '';
          if (isCompleted) {
            statusBadge = '<span class="completed-badge">✅ Завершен</span>';
          }

          el.innerHTML = `
            <div class="tcard__top">
              <div class="tcard__name">${this.escape(fmt.title(t))} ${statusBadge}</div>
              <div class="tcard__dt">${this.escape(fmt.time(t) || "—")}</div>
            </div>
            <div class="tcard__meta">
              ${sName ? `<div class="chip"><i class="fa-solid fa-layer-group"></i><span>${this.escape(sName)}</span></div>` : ``}
              <div class="chip"><i class="fa-solid fa-user-group"></i><span>${seats ? `${reg}/${seats}` : `${reg}`}</span></div>
              ${waitingCount > 0 ? `<div class="chip"><i class="fa-solid fa-clock"></i><span>Очередь: ${waitingCount}</span></div>` : ''}
            </div>
          `;
          el.addEventListener("click", (e) => {
            e.preventDefault();
            this.openTournament(t);
          });
          daySection.appendChild(el);
        });

        root.appendChild(daySection);
      });
    }

    async renderTournament() {
      const t = this.currentTournament;
      if (!t) return;

      const isCompleted = t.status === 'completed';

      safeText($("tViewTitle"), fmt.title(t));
      safeText($("tViewLocation"), fmt.location(t));
      safeText($("tViewDateTime"), fmt.dateTime(t));
      safeText($("tViewRules"), fmt.rules(t));

      if (!isCompleted) {
        const seats = fmt.seats(t);
        const registered = this.getRegisteredCount(t);
        const isFull = seats > 0 && registered >= seats;

        safeText($("tViewSeats"), seats ? `${registered}/${seats}` : `${registered}`);

        const statusEl = $("tViewStatus");
        if (statusEl) {
          if (isFull && seats > 0) {
            statusEl.textContent = "❌ Мест нет";
            statusEl.style.color = "#ff6b6b";
          } else {
            statusEl.textContent = `✅ Свободно ${seats - registered} мест`;
            statusEl.style.color = "#4CAF50";
          }
        }

        const participants = this.dm.getTournamentParticipants ? 
          this.dm.getTournamentParticipants(t.id) : [];
        const waitingList = this.dm.getTournamentWaitingList ? 
          this.dm.getTournamentWaitingList(t.id) : [];

        const participantsCard = $("tViewPlayersList")?.closest('.card');
        if (participantsCard) {
          participantsCard.style.display = "block";
          this.renderParticipantsList(participants);
        }

        const waitingCard = $("tViewWaitingList")?.closest('.card');
        if (waitingCard) {
          if (waitingList.length > 0) {
            waitingCard.style.display = "block";
            this.renderWaitingList(waitingList);
          } else {
            waitingCard.style.display = "none";
          }
        }

        const actionBtn = $("tViewActionBtn");
        if (actionBtn) {
          actionBtn.style.display = "block";
          this.updateTournamentActionButton();
        }

        const oldResults = $("tViewResultsCard");
        if (oldResults) oldResults.remove();

      } else {
        safeText($("tViewSeats"), "—");

        const statusEl = $("tViewStatus");
        if (statusEl) {
          statusEl.textContent = "✅ Турнир завершен";
          statusEl.style.color = "#4CAF50";
        }

        const participantsCard = $("tViewPlayersList")?.closest('.card');
        if (participantsCard) participantsCard.style.display = "none";

        const waitingCard = $("tViewWaitingList")?.closest('.card');
        if (waitingCard) waitingCard.style.display = "none";

        const actionBtn = $("tViewActionBtn");
        if (actionBtn) actionBtn.style.display = "none";

        const results = await this.dm.getTournamentResults(t.id);
        const card = this.renderTournamentResultsCard(results);
        const container = $("page-tournament")?.querySelector('.pagepad');

        if (container) {
          const old = $("tViewResultsCard");
          if (old) old.remove();

          const rulesCard = $("tViewRules")?.closest('.card');
          if (rulesCard && rulesCard.nextSibling) {
            container.insertBefore(card, rulesCard.nextSibling);
          } else {
            container.appendChild(card);
          }
        }
      }
    }

    renderParticipantsList(participants) {
  const listEl = $("tViewPlayersList");
  if (!listEl) return;

  listEl.innerHTML = "";

  if (!participants.length) {
    listEl.innerHTML = `<div class="txt" style="color:rgba(247,243,234,.60); padding: 20px; text-align: center;">Пока нет участников</div>`;
    return;
  }

  // Разделяем участников на тех, у кого есть фиксированный номер, и остальных
  const fixedParticipants = [];
  const normalParticipants = [];

  participants.forEach(reg => {
    if (reg.player?.fixed_number) {
      fixedParticipants.push(reg);
    } else {
      normalParticipants.push(reg);
    }
  });

  // Сортируем фиксированных по их номерам (7, 10 и т.д.)
  fixedParticipants.sort((a, b) => a.player.fixed_number - b.player.fixed_number);
  
  // Сортируем обычных по дате регистрации
  normalParticipants.sort((a, b) => {
    return new Date(a.registered_at || a.created_at) - new Date(b.registered_at || b.created_at);
  });

  // Собираем все занятые фиксированные номера
  const usedFixedNumbers = new Set(fixedParticipants.map(p => p.player.fixed_number));
  
  // Генерируем доступные номера для обычных игроков, пропуская занятые
  const availableNumbers = [];
  let nextNum = 1;
  for (let i = 0; i < normalParticipants.length; i++) {
    while (usedFixedNumbers.has(nextNum)) {
      nextNum++;
    }
    availableNumbers.push(nextNum);
    nextNum++;
  }

  // Сначала отображаем фиксированных (они всегда сверху)
  fixedParticipants.forEach((reg, index) => {
    const player = reg.player;
    const nick = player.nickname || player.name || `#${player.id}`;
    const isCurrentPlayer = this.player && !this.player.isTemp && String(player.id) === String(this.player.id);
    
    // Для фиксированных показываем их реальный номер
    const displayNum = player.fixed_number;

    const row = document.createElement("div");
    row.className = `pitem ${isCurrentPlayer ? 'pitem--highlight' : ''}`;

    const photoHtml = player.photo_url 
      ? `<img src="${player.photo_url}" class="player-photo" alt="">` 
      : `<div class="player-avatar">${nick.charAt(0).toUpperCase()}</div>`;

    row.innerHTML = `
      <div style="display: flex; align-items: center; gap: 12px; width: 100%;">
        <span style="font-weight: 900; color: #C9A959; min-width: 30px;">${displayNum}</span>
        ${photoHtml}
        <span class="player-name">${this.escape(nick)} ★</span>
      </div>
    `;

    listEl.appendChild(row);
  });

  // Затем отображаем обычных игроков с доступными номерами
  normalParticipants.forEach((reg, index) => {
    const player = reg.player;
    const nick = player.nickname || player.name || `#${player.id}`;
    const isCurrentPlayer = this.player && !this.player.isTemp && String(player.id) === String(this.player.id);
    
    // Для обычных показываем следующий доступный номер
    const displayNum = availableNumbers[index];

    const row = document.createElement("div");
    row.className = `pitem ${isCurrentPlayer ? 'pitem--highlight' : ''}`;

    const photoHtml = player.photo_url 
      ? `<img src="${player.photo_url}" class="player-photo" alt="">` 
      : `<div class="player-avatar">${nick.charAt(0).toUpperCase()}</div>`;

    row.innerHTML = `
      <div style="display: flex; align-items: center; gap: 12px; width: 100%;">
        <span style="font-weight: 900; color: #C9A959; min-width: 30px;">${displayNum}</span>
        ${photoHtml}
        <span class="player-name">${this.escape(nick)}</span>
      </div>
    `;

    listEl.appendChild(row);
  });
}
    renderWaitingList(waitingList) {
      const listEl = $("tViewWaitingList");
      const parentCard = listEl?.closest('.card');
      if (!listEl || !parentCard) return;

      listEl.innerHTML = "";

      if (!waitingList.length) {
        parentCard.style.display = 'none';
        return;
      }

      parentCard.style.display = 'block';

      waitingList.forEach((reg) => {
        const player = reg.player;
        if (!player) return;

        const nick = player.nickname || player.name || `#${player.id}`;
        const position = reg.waiting_position;

        const row = document.createElement("div");
        row.className = "pitem pitem--waiting";

        const photoHtml = player.photo_url 
          ? `<img src="${player.photo_url}" class="player-photo" alt="">` 
          : `<div class="player-avatar">${nick.charAt(0).toUpperCase()}</div>`;

        row.innerHTML = `
          <div style="display: flex; align-items: center; gap: 12px; width: 100%;">
            <span style="font-weight: 900; color: #C9A959; min-width: 30px;">#${position}</span>
            ${photoHtml}
            <span class="player-name">${this.escape(nick)}</span>
          </div>
        `;

        listEl.appendChild(row);
      });
    }

    // МЕТОД: проверка статуса турнира
    async checkTournamentStatus() {
      const t = this.currentTournament;
      if (!t || !this.player || this.player.isTemp) return null;

      try {
        const response = await fetch(API_BASE + `tournament-status.php?tournament_id=${encodeURIComponent(t.id)}&player_id=${encodeURIComponent(this.player.id)}`, { credentials: 'include' });
        const data = await response.json();
        return data;
      } catch (e) {
        console.error('Failed to check tournament status:', e);
        return null;
      }
    }

    // МЕТОД: запрос на занятие места
    async requestSeat() {
      // Предотвращаем повторные вызовы
      if (this.isRequestingSeat) {
        console.log('Already requesting seat');
        return;
      }

      const t = this.currentTournament;
      const btn = $("tViewActionBtn");
      if (!t || !this.player || this.player.isTemp) return;

      this.isRequestingSeat = true;

      // Блокируем кнопку сразу
      if (btn) {
        btn.disabled = true;
        btn.textContent = "⏳ Отправка...";
      }

      try {
        const response = await fetch(API_BASE + 'request-seat.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            player_id: this.player.id,
            tournament_id: t.id
          })
        });

        const data = await response.json();

        if (response.ok) {
          this.toast(data.message || 'Запрос отправлен');
          // Ждем немного перед обновлением
          setTimeout(async () => {
            await this.dm.loadData();
            this.isRequestingSeat = false;
            this.updateTournamentActionButton();
          }, 1500);
        } else {
          this.toast(data.error || 'Ошибка');
          this.isRequestingSeat = false;
          if (btn) {
            btn.disabled = false;
            this.updateTournamentActionButton();
          }
        }
      } catch (e) {
        console.error('Failed to request seat:', e);
        this.toast('Ошибка соединения');
        this.isRequestingSeat = false;
        if (btn) {
          btn.disabled = false;
          this.updateTournamentActionButton();
        }
      }
    }

    // ОБНОВЛЕННЫЙ МЕТОД: обновление кнопки действия
    async updateTournamentActionButton() {
      const t = this.currentTournament;
      const btn = $("tViewActionBtn");
      if (!btn || !t) return;

      // Если турнир завершен - скрываем кнопку
      if (t.status === 'completed') {
        btn.style.display = 'none';
        return;
      }

      // Если турнир не активен (UPCOMING) — запись недоступна
      const tStatus = String(t.status || '').toLowerCase();
      if (tStatus !== 'active') {
        btn.style.display = 'block';
        btn.style.opacity = "1";
        btn.textContent = "⏳ Запись скоро откроется";
        btn.disabled = true;
        btn.classList.remove("waiting-btn");
        btn.onclick = null;
        return;
      }

      const seats = fmt.seats(t);
      const registered = this.getRegisteredCount(t);
      const isFull = seats > 0 && registered >= seats;

      const playerReg = this.getPlayerRegistration(t.id);
      const isRegistered = playerReg && playerReg.waiting_position === null;
      const isInWaiting = playerReg && playerReg.waiting_position !== null;

      // По умолчанию считаем, что игрок не занял место
      let isSeated = false;
      let sessionActive = false;
      let seatStatus = null;
      let tableNumber = null;

      // Если игрок зарегистрирован, проверяем статус
      try {
        const status = await this.checkTournamentStatus();
        sessionActive = status?.session_active || false;
        const registration = status?.registration;
        seatStatus = registration?.seat_status;
        tableNumber = registration?.table_number;

        // Проверяем, есть есть запись в tournament_seating
        isSeated = tableNumber !== null && tableNumber !== undefined;

        console.log('Tournament status:', { 
          sessionActive, 
          seatStatus, 
          isSeated, 
          tableNumber,
          isRegistered,
          isInWaiting
        });
      } catch (e) {
        console.error('Error checking tournament status:', e);
      }

      btn.style.display = 'block';
      btn.style.opacity = "1";

      // Убираем все предыдущие обработчики
      btn.onclick = null;

      // Если идет запрос на занятие места - блокируем кнопку
      if (this.isRequestingSeat) {
        btn.textContent = "⏳ Отправка...";
        btn.disabled = true;
        btn.classList.remove("waiting-btn");
      }
      // Если игрок уже посажен (реально занял место за столом)
      else if (isSeated) {
        btn.textContent = "✅ Вы заняли место";
        btn.disabled = true;
        btn.classList.remove("waiting-btn");
      }
      // Если запрос уже отправлен
      else if (seatStatus === 'waiting_for_seat') {
        btn.textContent = "⏳ Ожидайте администратора";
        btn.disabled = true;
        btn.classList.remove("waiting-btn");
      }
      // Если турнир активен и игрок зарегистрирован
      else if (sessionActive && isRegistered) {
        btn.textContent = "🪑 Занять свое место";
        btn.classList.remove("waiting-btn");
        btn.disabled = false;
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.requestSeat();
        };
      }
      // Обычная регистрация/отмена
      else if (isRegistered) {
        btn.textContent = "Отменить участие";
        btn.classList.remove("waiting-btn");
        btn.disabled = false;
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.onTournamentAction();
        };
      } else if (isInWaiting) {
        btn.textContent = `❌ Отменить (лист ожидания #${playerReg.waiting_position})`;
        btn.classList.add("waiting-btn");
        btn.disabled = false;
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.onTournamentAction();
        };
      } else if (isFull) {
        btn.textContent = "📝 В лист ожидания";
        btn.classList.add("waiting-btn");
        btn.disabled = false;
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.onTournamentAction();
        };
      } else {
        btn.textContent = "Участвовать";
        btn.classList.remove("waiting-btn");
        btn.disabled = false;
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.onTournamentAction();
        };
      }
    }

    async onTournamentAction() {
      const t = this.currentTournament;
      const btn = $("tViewActionBtn");
      if (!t || !btn || !this.player || this.player.isTemp || t.status === 'completed') {
        if (this.player?.isTemp) {
          this.toast("Сначала примите соглашение");
        }
        return;
      }

      const playerReg = this.getPlayerRegistration(t.id);
      const isRegistered = playerReg && playerReg.waiting_position === null;
      const isInWaiting = playerReg && playerReg.waiting_position !== null;

      // Защита: если турнир upcoming, не даём записаться
      const st = String(t.status || '').toLowerCase();
      if (!isRegistered && !isInWaiting && st !== 'active') {
        this.toast("Запись скоро откроется");
        this.updateTournamentActionButton();
        return;
      }

      try {
        btn.disabled = true;
        btn.textContent = "…";

        if (isRegistered || isInWaiting) {
          const res = await this.dm.unregisterPlayerForTournament(this.player.id, t.id);
          if (!res?.success) throw new Error(res?.error || "Ошибка");
          this.toast(isInWaiting ? "Заявка из листа ожидания отменена" : "Участие отменено");
        } else {
          const res = await this.dm.registerPlayerForTournament(this.player.id, t.id);
          if (!res?.success) throw new Error(res?.error || "Ошибка");

          if (res.isWaiting) {
            this.toast(`Вы в листе ожидания (позиция ${res.waitingPosition})`);
          } else {
            this.toast("Вы записаны");
          }
        }

        await this.dm.loadData();
        this.calendarTournaments = this.dm.tournaments || [];
        this.buildSeriesFromData();
        this.renderTournament();
        this.renderMain();
        this.renderTournaments();
        this.renderProfile();
        this.updateCalendar();
      } catch (e) {
        console.error(e);
        this.toast("Не удалось");
      } finally {
        btn.disabled = false;
        this.updateTournamentActionButton();
      }
    }

    bindAuthUI() {
      const bindSendBtn = $("bindEmailSendBtn");
      const bindVerifyBtn = $("bindEmailVerifyBtn");
      const loginSendBtn = $("emailLoginSendBtn");
      const loginVerifyBtn = $("emailLoginVerifyBtn");
      const logoutBtn = $("emailLogoutBtn");

      if (bindSendBtn) {
        bindSendBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          const email = String($("bindEmailInput")?.value || "").trim();
          if (!email) return this.toast("Введите email");
          if (!this.player?.id || this.player?.isTemp) return this.toast("Сначала войдите через Telegram");
          try {
            bindSendBtn.disabled = true;
            await this.dm.sendBindEmailCode(this.player.id, email);
            this.toast("Код отправлен на email");
            const codeWrap = $("bindEmailCodeWrap");
            if (codeWrap) codeWrap.style.display = "block";
          } catch (err) {
            this.toast(err?.message || "Не удалось отправить код");
          } finally {
            bindSendBtn.disabled = false;
          }
        });
      }

      if (bindVerifyBtn) {
        bindVerifyBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          const code = String($("bindEmailCodeInput")?.value || "").trim();
          if (!code) return this.toast("Введите код");
          try {
            bindVerifyBtn.disabled = true;
            const res = await this.dm.verifyBindEmailCode(this.player.id, code);
            if (res?.player) {
              this.player = res.player;
              await this.dm.loadData();
              this.renderAll();
            }
            this.toast("Email привязан");
          } catch (err) {
            this.toast(err?.message || "Не удалось подтвердить код");
          } finally {
            bindVerifyBtn.disabled = false;
          }
        });
      }

      if (loginSendBtn) {
        loginSendBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          const email = String($("emailLoginInput")?.value || "").trim();
          if (!email) return this.toast("Введите email");
          try {
            loginSendBtn.disabled = true;
            await this.dm.sendLoginEmailCode(email);
            this.toast("Код отправлен на email");
            const codeWrap = $("emailLoginCodeWrap");
            if (codeWrap) codeWrap.style.display = "block";
          } catch (err) {
            this.toast(err?.message || "Не удалось отправить код");
          } finally {
            loginSendBtn.disabled = false;
          }
        });
      }

      if (loginVerifyBtn) {
        loginVerifyBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          const email = String($("emailLoginInput")?.value || "").trim();
          const code = String($("emailLoginCodeInput")?.value || "").trim();
          if (!email || !code) return this.toast("Введите email и код");
          try {
            loginVerifyBtn.disabled = true;
            const res = await this.dm.verifyLoginEmailCode(email, code);
            if (res?.player) {
              this.player = res.player;
              this.authMode = 'email';
              await this.dm.loadData();
              this.renderAll();
            }
            this.toast("Вход выполнен");
          } catch (err) {
            this.toast(err?.message || "Не удалось войти");
          } finally {
            loginVerifyBtn.disabled = false;
          }
        });
      }

      if (logoutBtn) {
        logoutBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          try {
            await this.dm.logoutEmailSession();
          } catch {}
          location.reload();
        });
      }
    }

    updateAuthBlocks(currentPlayer) {
      const bindBlock = $("bindEmailBlock");
      const loginBlock = $("emailLoginBlock");
      const linkedBlock = $("emailLinkedBlock");
      const logoutBtn = $("emailLogoutBtn");
      const linkedValue = $("linkedEmailValue");

      if (bindBlock) bindBlock.style.display = "none";
      if (loginBlock) loginBlock.style.display = "none";
      if (linkedBlock) linkedBlock.style.display = "none";
      if (logoutBtn) logoutBtn.style.display = "none";

      const hasVerifiedEmail = !!currentPlayer?.email && !!currentPlayer?.email_verified_at;
      const isTelegramPlayer = !!currentPlayer?.telegram_id && !currentPlayer?.isTemp;
      const isEmailSession = this.authMode === 'email';

      if (hasVerifiedEmail && linkedBlock) {
        linkedBlock.style.display = "block";
        safeText(linkedValue, currentPlayer.email);
      }

      if (isTelegramPlayer && !hasVerifiedEmail && bindBlock) {
        bindBlock.style.display = "block";
      }

      if (!this.user?.id && (!currentPlayer || currentPlayer.isTemp) && loginBlock) {
        loginBlock.style.display = "block";
      }

      if (isEmailSession && logoutBtn) {
        logoutBtn.style.display = "inline-flex";
      }
    }

    async renderProfile() {
      const p = this.player;
      if (!p) return;

      const currentPlayer = this.dm.findPlayerById(p.id) || p;
      this.updateAuthBlocks(currentPlayer);

      safeText($("profileName"), currentPlayer.nickname || currentPlayer.name || "—");
      safeText($("profilePoints"), currentPlayer.points ?? 0);
      safeText($("profileBounty"), currentPlayer.bounty ?? 0);

      const nickInput = $("profileNickInput");
  const nickSave = $("profileNickSave");

      if (nickInput && nickSave) {
    if (currentPlayer.nickname_changed) {
      nickInput.disabled = true;
      nickSave.disabled = true;
      nickSave.textContent = "Изменено";
      nickInput.placeholder = "Ник уже изменен";
      nickInput.value = currentPlayer.nickname || "";
    } else {
      nickInput.disabled = false;
      nickSave.disabled = false;
      nickSave.textContent = "Сохранить";
      nickInput.value = currentPlayer.nickname || "";
    }
  }

      const avatarEl = $("profileAvatar");
      if (avatarEl) {
        if (currentPlayer.photo_url) {
          avatarEl.innerHTML = `<img src="${currentPlayer.photo_url}" alt="">`;
        } else {
          const initial = (currentPlayer.nickname || currentPlayer.name || "?").charAt(0).toUpperCase();
          avatarEl.innerHTML = `<div class="avatar-placeholder">${initial}</div>`;
        }
      }

      const regs = Array.isArray(this.dm.registrations) ? this.dm.registrations : [];
      const myRegs = regs.filter((r) => String(r.player_id) === String(p.id));

      let myResults = [];
      try { 
        myResults = await this.dm.getPlayerResults(p.id); 
      } catch { 
        myResults = []; 
      }

      safeText($("profileTournaments"), myResults.length);

      const list = $("profileRegsList");
      if (!list) return;
      list.innerHTML = "";

      if (!myRegs.length && !myResults.length) {
        list.innerHTML = `<div class="txt" style="color:rgba(247,243,234,.60)">Пока нет записей</div>`;
        return;
      }

      const tMap = new Map();
      (Array.isArray(this.dm.tournaments) ? this.dm.tournaments : []).forEach(t => tMap.set(String(t.id), t));

      const resByTid = new Map(myResults.map(r => [String(r.tournament_id), r]));

      const sortedRegs = [...myRegs].sort((a, b) => {
        const tA = tMap.get(String(a.tournament_id));
        const tB = tMap.get(String(b.tournament_id));
        const statusA = tA?.status || 'upcoming';
        const statusB = tB?.status || 'upcoming';

        if (statusA === 'completed' && statusB !== 'completed') return -1;
        if (statusA !== 'completed' && statusB === 'completed') return 1;

        const dateA = tA?.date || '';
        const dateB = tB?.date || '';
        return dateB.localeCompare(dateA);
      });

      sortedRegs.slice(0, 30).forEach((r) => {
        const t = tMap.get(String(r.tournament_id));
        if (!t) return;

        const name = fmt.title(t);
        const dt = fmt.dateTime(t);
        const isWaiting = r.waiting_position !== null;
        const isCompleted = t.status === 'completed';
        const result = resByTid.get(String(t.id));

        const row = document.createElement("div");
        row.className = "pitem";

        if (isCompleted && result) {
          row.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 4px; width: 100%;">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                ${isWaiting ? '<span class="waiting-badge">Очередь</span>' : ''}
                <span style="font-weight: 900;">${this.escape(name)}</span>
                <span style="color: #4CAF50; font-size: 12px;">✅ Завершен</span>
              </div>
              <div style="display: flex; gap: 16px; color: rgba(247,243,234,.7); font-size: 13px; flex-wrap: wrap;">
                <span>🏆 Место: ${result.place ? '#' + result.place : '—'}</span>
                <span>🎯 Очки: ${result.points || 0}</span>
                <span>💀 Баунти: ${result.bounty || 0}</span>
              </div>
              <div style="color:rgba(247,243,234,.4);font-size:11px;">${this.escape(dt)}</div>
            </div>
          `;
        } else {
          row.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 4px; width: 100%;">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                ${isWaiting ? '<span class="waiting-badge">Очередь</span>' : ''}
                <span style="font-weight: 900;">${this.escape(name)}</span>
              </div>
              <div style="color:rgba(247,243,234,.4);font-size:11px;">${this.escape(dt)}</div>
            </div>
          `;
        }

        row.addEventListener("click", (e) => { 
          e.preventDefault(); 
          if (t) this.openTournament(t); 
        });
        list.appendChild(row);
      });

      // Применяем блокировку смены ника (если уже меняли)
      this.applyNickChangeLockUI();
    }

    renderRating() {
      const body = $("ratingTableBody");
      if (!body) return;
      body.innerHTML = "";

      let players = Array.isArray(this.dm.players) ? [...this.dm.players] : [];

      if (this.ratingSeries !== "Глобальный") {
        const tournaments = Array.isArray(this.dm.tournaments) ? this.dm.tournaments : [];
        const seriesTournaments = tournaments.filter(t => {
          return String(fmt.series(t) || "") === String(this.ratingSeries);
        });

        const tournamentIds = new Set(seriesTournaments.map(t => String(t.id)));
        const registrations = Array.isArray(this.dm.registrations) ? this.dm.registrations : [];
        const filteredRegs = registrations.filter(r => tournamentIds.has(String(r.tournament_id)));

        const playerIds = new Set(filteredRegs.map(r => String(r.player_id)));
        players = players.filter(p => playerIds.has(String(p.id)));
      }

      if (this.ratingSearchQuery) {
        players = players.filter(p => 
          (p.nickname || p.name || "").toLowerCase().includes(this.ratingSearchQuery)
        );
      }

      players.sort((a, b) => {
        const valA = Number(a?.[this.ratingSortField] ?? 0);
        const valB = Number(b?.[this.ratingSortField] ?? 0);

        if (this.ratingSortDirection === "asc") {
          return valA - valB;
        } else {
          return valB - valA;
        }
      });

      this.updateSortIcons();

      players.slice(0, 200).forEach((p, i) => {
        const nick = p.nickname || p.name || `#${p.id}`;
        const bounty = Number(p.bounty ?? 0);
        const pts = Number(p.points ?? 0);
        const isCurrentPlayer = this.player && !this.player.isTemp && String(p.id) === String(this.player.id);

        const row = document.createElement("div");
        row.className = `rrow ${isCurrentPlayer ? 'rrow--highlight' : ''}`;
        row.innerHTML = `
          <div>${i + 1}</div>
          <div class="rnick">${this.escape(nick)}</div>
          <div class="tr" style="font-weight:900; text-align: center;">${bounty}</div>
          <div class="tr" style="font-weight:900; text-align: center;">${pts}</div>
        `;
        body.appendChild(row);
      });

      if (!players.length) {
        body.innerHTML = `<div class="txt" style="color:rgba(247,243,234,.60); padding: 20px; text-align: center;">Нет данных</div>`;
      }
    }

    updateSortIcons() {
      const sortBounty = $("sortBounty");
      const sortPoints = $("sortPoints");

      [sortBounty, sortPoints].forEach(el => {
        if (el) {
          el.classList.remove("asc", "desc");
          const icon = el.querySelector("i");
          if (icon) icon.style.opacity = "0.5";
        }
      });

      let activeEl = null;
      if (this.ratingSortField === "bounty") activeEl = sortBounty;
      else if (this.ratingSortField === "points") activeEl = sortPoints;

      if (activeEl) {
        activeEl.classList.add(this.ratingSortDirection);
        const icon = activeEl.querySelector("i");
        if (icon) icon.style.opacity = "1";
      }
    }

    async ensureConsentFlow() {
  const modal = $("consentModal");
  if (!modal) return false;

  let accepted = false;

  if (this.player && this.player.id && !this.player.id.toString().startsWith('temp_')) {
    try {
      accepted = (typeof this.dm.hasAcceptedConsent === "function") 
        ? await this.dm.hasAcceptedConsent(this.player.id) 
        : false;
    } catch (e) {
      console.error('Error checking consent:', e);
    }
  }

  if (accepted && this.player && !this.player.isTemp) {
    modal.classList.remove("modal--on");
    return false;
  }

  modal.classList.add("modal--on");

  const scroll = $("consentScroll");
  const acceptBtn = $("consentAccept");
  const nickRow = $("consentNickRow");
  const nickInput = $("consentNick");

  if (nickInput && this.player?.nickname) {
    nickInput.value = this.player.nickname;
  }

  const unlock = () => {
    if (acceptBtn) { 
      acceptBtn.disabled = false; 
      acceptBtn.classList.remove("bigbtn--disabled");
      acceptBtn.textContent = "Принять и продолжить";
    }
    if (nickRow) nickRow.style.display = "block";
  };

  const onScroll = () => {
    if (!scroll) return;
    const atBottom = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 10;
    if (atBottom) unlock();
  };

  if (scroll) scroll.addEventListener("scroll", onScroll);
  setTimeout(onScroll, 100);

  return new Promise((resolve) => {
    // Создаем функцию-обработчик
    const acceptHandler = async () => {
      const nn = String(nickInput?.value || "").trim();
      if (!nn) { 
        this.toast("Введите ник"); 
        return; 
      }

      try {
        let playerId = this.player?.id;

        if (!playerId || playerId.toString().startsWith('temp_')) {
          const tgId = this.user?.id || 0;
          const tgName = [this.user?.first_name, this.user?.last_name].filter(Boolean).join(' ') || nn;
          const tgUsername = this.user?.username || null;
          
          try {
  const newPlayerId = await this.dm.createPlayer(tgId, tgName, nn, tgUsername);
  
  if (newPlayerId) {
    await this.dm.loadData();
    this.player = this.dm.findPlayerById(newPlayerId);
  } else {
    throw new Error('Failed to create player');
  }
} catch (err) {
  // Проверяем ошибку - ник уже занят
  if (err.message && (
      err.message.includes('Duplicate') || 
      err.message.includes('1062') ||
      err.message.includes('занят') ||
      err.message.includes('already exists')
  )) {
    this.toast('❌ Этот ник уже занят, выберите другой');
    // Очищаем поле и ставим фокус
    if (nickInput) {
      nickInput.value = '';
      nickInput.focus();
    }
    // НЕ возвращаем resolve, НЕ закрываем модалку
    return; // ← ВАЖНО: просто return, не закрывает модалку
  } else {
    this.toast('Ошибка при создании игрока');
    console.error(err);
    return;
  }
}
        } else {
          try {
            if (typeof this.dm.updatePlayerNickname === "function") {
              await this.dm.updatePlayerNickname(this.player.id, nn);
              this.player.nickname = nn;
              this.player.name = nn;
            }
          } catch (err) {
            if (err.message && (
                err.message.includes('Duplicate') || 
                err.message.includes('1062') ||
                err.message.includes('занят') ||
                err.message.includes('already exists')
            )) {
              this.toast('❌ Этот ник уже занят, выберите другой');
              if (nickInput) {
                nickInput.value = '';
                nickInput.focus();
              }
              return;
            } else {
              this.toast('Ошибка при сохранении');
              console.error(err);
              return;
            }
          }
        }

        if (typeof this.dm.setAcceptedConsent === "function" && this.player?.id) {
          await this.dm.setAcceptedConsent(this.player.id, true);
        }

        modal.classList.remove("modal--on");
        
        // Убираем обработчик после успеха
        if (acceptBtn) {
          acceptBtn.removeEventListener("click", acceptHandler);
        }

        this.buildSeriesFromData();
        this.buildRatingSeriesFromData();
        this.renderAll();
        this.applyNickChangeLockUI();

        resolve(true);
      } catch (e) {
        console.error('Error in consent flow:', e);
        this.toast("Ошибка при сохранении");
      }
    };

    // Добавляем обработчик без { once: true }
    if (acceptBtn) {
      acceptBtn.addEventListener("click", acceptHandler);
    }
  });
}

    openQna() {
      const m = $("qnaModal");
      const b = $("qnaBody");
      if (!m || !b) return;

      b.innerHTML = `
        <div class="txt">
          <p style="font-weight:900; font-size:16px; margin:0 0 12px;">Частые вопросы</p>

          <p><b>1. Это вообще легально?</b></p>
          <p>Да. Полностью.</p>
          <p>В клубе нет игры на деньги, призов и ставок, поэтому формат не относится к азартным играм.<br>
          В России запрещён покер с денежными и материальными выигрышами — у нас этого нет.</p>
          <p>Покер как интеллектуальная игра законом не запрещён.</p>

          <p><b>2. Тогда в чём смысл играть?</b></p>
          <p>В игре, людях и атмосфере.</p>
          <p><b>RAISE CLUB</b> — это:</p>
          <p>• спортивный формат<br>
          • рейтинг<br>
          • развитие навыков<br>
          • сильное комьюнити<br>
          • нормальный сервис</p>
          <p>Ты играешь без риска для кошелька, но с азартом, стратегией и конкуренцией.</p>

          <p><b>3. Сколько стоит участие?</b></p>
          <p>Фиксированно — <b>1000₽</b>.</p>
          <p>Это организационный взнос за:</p>
          <p>• участие в турнире<br>
          • использование оборудования<br>
          • фишки и организацию процесса</p>
          <p>Повторный вход (re-entry) — также <b>1000₽</b>.<br>
          Сумма не зависит от результата игры.</p>

          <p><b>4. Что такое рейтинг?</b></p>
          <p>Это система, которая показывает уровень игроков.</p>
          <p>Очки начисляются за хорошие результаты в турнирах — попадание в топ-18.<br>
          Рейтинг:</p>
          <p>• никуда не конвертируется<br>
          • ни на что не обменивается<br>
          • не имеет денежной ценности</p>
          <p>Это чисто спортивный показатель.</p>
          <p>Посмотреть свой рейтинг можно в приложении клуба.</p>

          <p><b>5. Что даёт высокий рейтинг?</b></p>
          <p>Главное — доступ к <b>Финалу месяца</b>.</p>

          <p><b>6. Что такое Финал месяца?</b></p>
          <p>Это главный турнир месяца для лидеров рейтинга.</p>
          <p>• участие бесплатное<br>
          • формат Freezeout<br>
          • выездной ивент<br>
          • отдельная атмосфера</p>
          <p>Финал — не про призы, а про уровень игры и конкуренцию сильнейших.</p>
          <p>Места не продаются, не передаются и не обмениваются.</p>

          <p><b>7. Как записаться на игру?</b></p>
          <p>Сначала — первичная регистрация через администратора в Telegram.<br>
          После этого ты можешь записываться на турниры через приложение.</p>
          <p><b>Важно:</b> если регулярно бронировать места и не приходить — доступ к записи может быть временно ограничен.</p>

          <p><b>8. Что если мест уже нет?</b></p>
          <p>Если турнир заполнен, можно встать в лист ожидания.</p>
          <p>Если кто-то отказывается — участники из листа ожидания попадают в основной список по очереди.<br>
          Иногда по согласованию с администратором можно приехать и занять живую очередь.</p>

          <p><b>9. Что такое поздняя регистрация?</b></p>
          <p>Это время, в течение которого можно подключиться к турниру, если ты опоздал или вылетел.</p>
          <p>По будням — до 21:45<br>
          По выходным — до 21:00</p>
          <p>После этого есть 20-минутный перерыв, в который также можно зайти в игру.</p>

          <p><b>10. Что такое стартовый стек?</b></p>
          <p>Стартовый стек — это фишки, которые ты получаешь на время участия.</p>
          <p>• 30 000 фишек<br>
          • фишки не деньги<br>
          • их нельзя обменять<br>
          • они используются только в рамках турнира</p>
          <p>Это игровой реквизит.</p>

          <p><b>11. Есть ли возрастные ограничения?</b></p>
          <p>Да. Формат 18+.<br>
          Документы проверяются перед участием.</p>

          <p><b>12. Можно ли выиграть деньги или призы?</b></p>
          <p>Нет.</p>
          <p>• денежных призов нет<br>
          • призовых фондов нет<br>
          • выплаты запрещены</p>
          <p>Иногда возможны символические вещи от клуба (например, мерч), не имеющие рыночной стоимости.</p>

          <p style="margin-top: 14px;">Если не нашли ответ на свой вопрос —<br>
          пишите администратору или в чат клуба.</p>
        </div>
      `;
      m.classList.add("modal--on");
      const closeBtn = $("qnaClose");
      if (closeBtn) {
        closeBtn.addEventListener("click", (e) => {
          e.preventDefault();
          m.classList.remove("modal--on");
        }, { once: true });
      }
    }

    openAbout() {
      const m = $("aboutModal");
      if (!m) return;
      m.classList.add("modal--on");
      const closeBtn = $("aboutClose");
      if (closeBtn) {
        closeBtn.addEventListener("click", (e) => {
          e.preventDefault();
          m.classList.remove("modal--on");
        }, { once: true });
      }
    }

    openSheet(title, items, active, onPick) {
      const overlay = $("overlay");
      const sheet = $("sheet");
      const list = $("sheetList");
      const tt = $("sheetTitle");
      if (!overlay || !sheet || !list || !tt) return;

      tt.textContent = title;
      list.innerHTML = "";

      items.forEach((it) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sheet__item" + (it === active ? " sheet__item--active" : "");
        b.textContent = it;
        b.addEventListener("click", (e) => {
          e.preventDefault();
          onPick(it); 
          this.closeSheet();
        });
        list.appendChild(b);
      });

      overlay.style.display = "block";
      sheet.classList.add("sheet--open");
    }

    closeSheet() {
      const overlay = $("overlay");
      const sheet = $("sheet");
      if (overlay) overlay.style.display = "none";
      if (sheet) sheet.classList.remove("sheet--open");
    }

    async fetchJson(url, opts) {
      const res = await fetch(url, {
        credentials: "include",
        ...(opts || {})
      });
      const txt = await res.text();
      let data = null;
      try { data = txt ? JSON.parse(txt) : null; } catch { data = null; }
      if (!res.ok) {
        const msg = data?.error ? data.error : `HTTP ${res.status}`;
        throw new Error(msg);
      }
      return data;
    }

    renderTournamentResultsCard(results) {
      const old = $("tViewResultsCard");
      if (old) old.remove();

      const wrap = document.createElement("div");
      wrap.className = "card";
      wrap.id = "tViewResultsCard";

      const h = document.createElement("div");
      h.className = "card__h";
      h.textContent = "🏆 Результаты турнира";
      wrap.appendChild(h);

      if (!results || !results.length) {
        const empty = document.createElement("div");
        empty.className = "txt";
        empty.style.color = "rgba(247,243,234,.60)";
        empty.style.padding = "20px";
        empty.style.textAlign = "center";
        empty.textContent = "Результатов пока нет";
        wrap.appendChild(empty);
        return wrap;
      }

      const sorted = [...results].sort((a, b) => (a.place || 999) - (b.place || 999));

      const list = document.createElement("div");
      list.className = "plist";

      sorted.forEach((r) => {
        const nick = r.nickname || r.name || `#${r.player_id}`;
        const escapedNick = String(nick).replace(/[&<>"']/g, function(m) {
          return {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
          }[m];
        });

        const row = document.createElement("div");
        row.className = "pitem";
        row.style.padding = "16px";
        row.style.background = "linear-gradient(160deg, rgba(150,50,60,.25), rgba(100,20,30,.15))";
        row.style.border = "1px solid rgba(247,243,234,.12)";
        row.style.borderRadius = "16px";
        row.style.marginBottom = "8px";

        row.innerHTML = `
          <div style="display: flex; flex-direction: column; width: 100%; gap: 8px;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span style="font-weight: 900; color: #C9A959; min-width: 42px; font-size: 16px;">#${r.place || '—'}</span>
              <span style="font-weight: 900; font-size: 16px; color: #F7F3EA;">${escapedNick}</span>
            </div>
            <div style="display: flex; gap: 20px; margin-left: 52px; color: #C9A959; font-weight: 900;">
              <span style="display: flex; align-items: center; gap: 4px;">🎯 ${Number(r.points || 0)} очков</span>
              <span style="display: flex; align-items: center; gap: 4px;">💀 ${Number(r.bounty || 0)} баунти</span>
            </div>
          </div>
        `;
        list.appendChild(row);
      });

      wrap.appendChild(list);
      return wrap;
    }

    toast(msg) {
      const el = $("toast");
      if (!el) return;
      el.textContent = msg;
      el.style.display = "block";
      clearTimeout(this._toastT);
      this._toastT = setTimeout(() => { el.style.display = "none"; }, 1400);
    }

    escape(s) {
      return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    console.log("DOM loaded, starting app...");
    const app = new App();
    app.init().catch(console.error);
    window.__REIS_CLUB_APP__ = app;
  });
})();