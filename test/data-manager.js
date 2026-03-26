// data-manager.js
class DataManager {
  constructor() {
    this.players = [];
    this.tournaments = [];
    this.registrations = [];
    this.apiBase = new URL('./api/', window.location.href).toString();
  }

  async _request(url, options = {}) {
    try {
      const response = await fetch(this.apiBase + url, {
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        ...options
      });
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      
      if (!response.ok) {
        const msg = (data && data.error) ? data.error : `HTTP error! status: ${response.status}`;
        // Создаем ошибку с кодом статуса для лучшей обработки
        const error = new Error(msg);
        error.status = response.status;
        error.data = data;
        throw error;
      }
      return data;
    } catch (e) {
      console.error('API request failed:', e);
      throw e;
    }
  }

  async loadData() {
    try {
      const [players, tournaments, registrations] = await Promise.all([
        this._request('players.php'),
        this._request('tournaments.php'),
        this._request('registrations.php')
      ]);
      
      this.players = Array.isArray(players) ? players : [];
      this.tournaments = Array.isArray(tournaments) ? tournaments : [];
      this.registrations = Array.isArray(registrations) ? registrations : [];
      
      // Убеждаемся, что у всех игроков есть поле fixed_number
      this.players.forEach(p => {
        if (p.fixed_number === undefined) {
          p.fixed_number = null;
        }
      });
      
      console.log('Data loaded:', { 
        players: this.players.length, 
        tournaments: this.tournaments.length, 
        registrations: this.registrations.length 
      });
      
      return true;
    } catch (e) {
      console.error('Failed to load data:', e);
      this.players = [];
      this.tournaments = [];
      this.registrations = [];
      return false;
    }
  }

  async createPlayer(telegramId, name, nickname, username = null) {
    try {
      const payload = {
        telegram_id: telegramId && telegramId !== 0 ? telegramId : null,
        username: (username && String(username).trim() !== '') ? String(username).trim() : null,
        name: name,
        nickname: nickname
      };
      
      console.log('Creating player with payload:', payload);
      
      const result = await this._request('players.php', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      
      console.log('Create player result:', result);
      
      if (result && result.id) {
        await this.loadData();
        return result.id;
      }
      return null;
    } catch (e) {
      console.error('Failed to create player:', e);
      throw e; // Пробрасываем ошибку дальше с сохранением статуса
    }
  }

  async registerPlayerForTournament(playerId, tournamentId) {
    if (!this._isId(playerId) || !this._isId(tournamentId)) {
      return { success: false, error: "bad_args" };
    }

    try {
      const result = await this._request('registrations.php', {
        method: 'POST',
        body: JSON.stringify({
          player_id: playerId,
          tournament_id: tournamentId
        })
      });
      
      await this.loadData();
      return { 
        success: true, 
        isWaiting: result.isWaiting,
        waitingPosition: result.waitingPosition
      };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async unregisterPlayerForTournament(playerId, tournamentId) {
    if (!this._isId(playerId) || !this._isId(tournamentId)) {
      return { success: false, error: "bad_args" };
    }

    try {
      const result = await this._request('registrations.php', {
        method: 'DELETE',
        body: JSON.stringify({
          player_id: playerId,
          tournament_id: tournamentId
        })
      });
      
      await this.loadData();
      return { success: true, ...result };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  getTournamentParticipants(tournamentId) {
    const regs = this.registrations
      .filter(r => 
        String(r.tournament_id) === String(tournamentId) && 
        r.waiting_position === null
      )
      .sort((a, b) => {
        return new Date(a.registered_at || a.created_at) - new Date(b.registered_at || b.created_at);
      });
    
    const participants = regs.map(r => {
      const player = this.players.find(p => String(p.id) === String(r.player_id));
      return { ...r, player };
    });
    
    // Сортируем участников по номерам (сначала с фиксированными, потом остальные)
    return participants.sort((a, b) => {
      const numA = a.player?.fixed_number || a.player?.num || 999;
      const numB = b.player?.fixed_number || b.player?.num || 999;
      return numA - numB;
    });
  }

  getTournamentWaitingList(tournamentId) {
    const regs = this.registrations
      .filter(r => 
        String(r.tournament_id) === String(tournamentId) && 
        r.waiting_position !== null
      )
      .sort((a, b) => a.waiting_position - b.waiting_position);
    
    return regs.map(r => {
      const player = this.players.find(p => String(p.id) === String(r.player_id));
      return { ...r, player };
    });
  }

  getPlayerRegistration(playerId, tournamentId) {
    return this.registrations.find(r => 
      String(r.player_id) === String(playerId) && 
      String(r.tournament_id) === String(tournamentId)
    ) || null;
  }

  findPlayerByTelegramId(telegramId) {
    if (telegramId == null) return null;
    return this.players.find((p) => String(p.telegram_id) === String(telegramId)) || null;
  }

  findPlayerById(playerId) {
    if (playerId == null) return null;
    const player = this.players.find((p) => String(p.id) === String(playerId)) || null;
    
    // Убеждаемся, что у игрока есть поле fixed_number
    if (player && player.fixed_number === undefined) {
      player.fixed_number = null;
    }
    
    return player;
  }

  async updatePlayerNickname(playerId, nickname) {
    const nn = String(nickname || "").trim();
    if (!nn) return false;

    try {
      console.log('DataManager: updating nickname', { playerId, nickname: nn });
      
      const result = await this._request('players.php', {
        method: 'PUT',
        body: JSON.stringify({
          id: playerId,
          nickname: nn
        })
      });
      
      console.log('DataManager: update result', result);
      
      // Обновляем локальный кэш
      const player = this.players.find(p => p.id === playerId);
      if (player) {
        player.nickname = nn;
        player.name = nn;
        player.nickname_changed = true;
      }
      
      return true;
    } catch (e) {
      console.error('Failed to update nickname:', e);
      throw e;
    }
  }

  async hasAcceptedConsent(playerId) {
    if (!playerId) return false;
    try {
      const result = await this._request(`consent.php?player_id=${playerId}`);
      return result.accepted || false;
    } catch {
      return false;
    }
  }
  
  async setAcceptedConsent(playerId, v) {
    if (!playerId) return false;
    try {
      await this._request('consent.php', {
        method: 'POST',
        body: JSON.stringify({
          player_id: playerId,
          accepted: v
        })
      });
      return true;
    } catch {
      return false;
    }
  }

  async getTournamentResults(tournamentId) {
    try {
      const results = await this._request(`tournament_results.php?tournament_id=${tournamentId}`);
      console.log('Tournament results from API:', results);

      const arr = Array.isArray(results) ? results : [];

      // ДЕДУПЛИКАЦИЯ: иногда в БД могут быть дубли результатов.
      // Для отображения берем по одному результату на игрока (последний в выдаче выигрывает).
      const byPlayer = new Map();
      for (const r of arr) {
        if (!r) continue;
        byPlayer.set(String(r.player_id), r);
      }

      // Добавляем информацию об игроках, если её нет
      const enriched = Array.from(byPlayer.values()).map(r => {
        if (!r.nickname && !r.name) {
          const player = this.findPlayerById(r.player_id);
          return {
            ...r,
            nickname: player?.nickname || player?.name || `#${r.player_id}`,
            name: player?.name || player?.nickname || `#${r.player_id}`
          };
        }
        return r;
      });

      return enriched;
    } catch (e) {
      console.error('Failed to get tournament results:', e);
      return [];
    }
  }

  async getPlayerResults(playerId) {
    try {
      const results = await this._request(`tournament_results.php?player_id=${playerId}`);
      const arr = Array.isArray(results) ? results : [];

      // ДЕДУПЛИКАЦИЯ: по одному результату на турнир
      const byTournament = new Map();
      for (const r of arr) {
        if (!r) continue;
        byTournament.set(String(r.tournament_id), r);
      }
      return Array.from(byTournament.values());
    } catch (e) {
      console.error('Failed to get player results:', e);
      return [];
    }
  }



  async getEmailSession() {
    try {
      return await this._request('email-auth.php?action=session');
    } catch (e) {
      console.error('Failed to get email session:', e);
      return { authenticated: false, player: null };
    }
  }

  async sendBindEmailCode(playerId, email) {
    return this._request('email-auth.php?action=send_bind_code', {
      method: 'POST',
      body: JSON.stringify({ player_id: playerId, email })
    });
  }

  async verifyBindEmailCode(playerId, code) {
    return this._request('email-auth.php?action=verify_bind_code', {
      method: 'POST',
      body: JSON.stringify({ player_id: playerId, code })
    });
  }

  async sendLoginEmailCode(email) {
    return this._request('email-auth.php?action=send_login_code', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  }

  async verifyLoginEmailCode(email, code) {
    return this._request('email-auth.php?action=verify_login_code', {
      method: 'POST',
      body: JSON.stringify({ email, code })
    });
  }

  async logoutEmailSession() {
    return this._request('email-auth.php?action=logout', {
      method: 'POST',
      body: JSON.stringify({})
    });
  }

  parseDate(dateStr, timeStr) {
    try {
      const ds = String(dateStr || "").trim();
      const ts = String(timeStr || "").trim();
      const dParts = ds.split(".");
      let day = parseInt(dParts[0], 10);
      let month = parseInt(dParts[1], 10) - 1;
      let year = dParts[2] ? parseInt(dParts[2], 10) : new Date().getFullYear();
      if (!Number.isFinite(day) || !Number.isFinite(month)) return new Date(0);
      let hours = 0, minutes = 0;
      if (ts.includes(":")) {
        const tParts = ts.split(":");
        hours = parseInt(tParts[0], 10);
        minutes = parseInt(tParts[1], 10);
      }
      return new Date(year, month, day, hours || 0, minutes || 0, 0, 0);
    } catch {
      return new Date(0);
    }
  }

  getTotalPlayersCount() {
    return this.players.length;
  }

  getTotalTournamentsCount() {
    return this.tournaments.length;
  }

  _isId(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0;
  }
}

window.DataManager = DataManager;