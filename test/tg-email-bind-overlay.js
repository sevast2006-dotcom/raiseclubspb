(function () {
  const tg = window.Telegram && window.Telegram.WebApp;

  function getTelegramUser() {
    return tg && tg.initDataUnsafe && tg.initDataUnsafe.user
      ? tg.initDataUnsafe.user
      : null;
  }

  function isTelegramApp() {
    return !!getTelegramUser();
  }

  function isNewTelegramPlayer(player) {
    if (!player) return false;

    const hasPoints = Number(player.points || 0) > 0;
    const hasBounty = Number(player.bounty || 0) > 0;
    const hasKo = Number(player.ko || 0) > 0;
    const hasTournaments = Number(player.tournaments_played || 0) > 0;
    const changedNickname = Number(player.nickname_changed || 0) === 1;

    return !hasPoints && !hasBounty && !hasKo && !hasTournaments && !changedNickname;
  }

  function setMessage(el, text, ok = false) {
    if (!el) return;
    el.textContent = text || '';
    el.style.color = ok ? '#86e3a1' : '#ff8a8a';
  }

  function hideOldBlocks() {
    const emailLoginBlock = document.getElementById('emailLoginBlock');
    if (emailLoginBlock) {
      emailLoginBlock.style.display = 'none';
    }
  }

  function createOverlay(playerId) {
    if (document.getElementById('tgEmailBindOverlay')) {
      return;
    }

    const overlay = document.createElement('div');
    overlay.id = 'tgEmailBindOverlay';
    overlay.innerHTML = `
      <div style="
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,.86);
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      ">
        <div style="
          width: 100%;
          max-width: 420px;
          background: linear-gradient(180deg, #221010 0%, #140909 100%);
          border: 1px solid rgba(255,255,255,.08);
          border-radius: 24px;
          padding: 22px;
          color: #fff;
          font-family: Inter, Arial, sans-serif;
          box-shadow: 0 24px 60px rgba(0,0,0,.45);
        ">
          <div style="font-size: 24px; font-weight: 900; margin-bottom: 8px;">
            Введите email
          </div>

          <div style="font-size: 14px; opacity: .72; line-height: 1.5; margin-bottom: 16px;">
            Если у тебя уже был профиль на сайте, введи ту же почту — мы привяжем Telegram к нему.
            Если такой почты ещё нет, останется текущий аккаунт Telegram.
          </div>

          <input
            id="tgBindEmailInput"
            type="email"
            placeholder="your@email.com"
            style="
              width: 100%;
              padding: 14px;
              border-radius: 14px;
              border: 1px solid rgba(255,255,255,.12);
              background: rgba(255,255,255,.05);
              color: #fff;
              outline: none;
              box-sizing: border-box;
            "
          />

          <button
            id="tgBindSendBtn"
            style="
              margin-top: 12px;
              width: 100%;
              border: 0;
              border-radius: 16px;
              padding: 15px 16px;
              cursor: pointer;
              font-size: 16px;
              font-weight: 800;
              background: #f3c56b;
              color: #1b0d0d;
            "
          >
            Получить код
          </button>

          <div id="tgBindCodeWrap" style="display: none; margin-top: 14px;">
            <input
              id="tgBindCodeInput"
              type="text"
              maxlength="6"
              placeholder="Код из письма"
              style="
                width: 100%;
                padding: 14px;
                border-radius: 14px;
                border: 1px solid rgba(255,255,255,.12);
                background: rgba(255,255,255,.05);
                color: #fff;
                outline: none;
                box-sizing: border-box;
              "
            />

            <button
              id="tgBindVerifyBtn"
              style="
                margin-top: 12px;
                width: 100%;
                border: 0;
                border-radius: 16px;
                padding: 15px 16px;
                cursor: pointer;
                font-size: 16px;
                font-weight: 800;
                background: #f3c56b;
                color: #1b0d0d;
              "
            >
              Подтвердить
            </button>
          </div>

          <div
            id="tgBindMsg"
            style="
              min-height: 20px;
              margin-top: 12px;
              font-size: 13px;
              line-height: 1.45;
            "
          ></div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const emailInput = document.getElementById('tgBindEmailInput');
    const codeInput = document.getElementById('tgBindCodeInput');
    const codeWrap = document.getElementById('tgBindCodeWrap');
    const msg = document.getElementById('tgBindMsg');
    const sendBtn = document.getElementById('tgBindSendBtn');
    const verifyBtn = document.getElementById('tgBindVerifyBtn');

    async function readJsonSafe(res) {
      const text = await res.text();
      try {
        return text ? JSON.parse(text) : {};
      } catch (e) {
        return {
          error: 'Сервер вернул не JSON: ' + text.slice(0, 200)
        };
      }
    }

    sendBtn.addEventListener('click', async () => {
      const email = (emailInput.value || '').trim();

      if (!email) {
        setMessage(msg, 'Введите email');
        return;
      }

      sendBtn.disabled = true;
      setMessage(msg, '');

      try {
        const res = await fetch('./api/email-auth.php?action=send_bind_code', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            player_id: playerId,
            email
          })
        });

        const data = await readJsonSafe(res);

        if (!res.ok) {
          setMessage(msg, data.error || 'Не удалось отправить код');
          return;
        }

        codeWrap.style.display = 'block';
        setMessage(msg, data.message || 'Код отправлен', true);
        codeInput.focus();
      } catch (e) {
        setMessage(msg, 'Ошибка запроса: ' + e.message);
      } finally {
        sendBtn.disabled = false;
      }
    });

    verifyBtn.addEventListener('click', async () => {
      const code = (codeInput.value || '').trim();

      if (!code) {
        setMessage(msg, 'Введите код');
        return;
      }

      verifyBtn.disabled = true;
      setMessage(msg, '');

      try {
        const res = await fetch('./api/email-auth.php?action=verify_bind_code', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            player_id: playerId,
            code
          })
        });

        const data = await readJsonSafe(res);

        if (!res.ok) {
          setMessage(msg, data.error || 'Не удалось подтвердить код');
          return;
        }

        setMessage(msg, 'Email привязан. Перезагружаем…', true);
        setTimeout(() => {
          window.location.reload();
        }, 350);
      } catch (e) {
        setMessage(msg, 'Ошибка запроса: ' + e.message);
      } finally {
        verifyBtn.disabled = false;
      }
    });
  }

  async function fetchTelegramPlayer(telegramId) {
    const res = await fetch('./api/players.php?telegram_id=' + encodeURIComponent(telegramId), {
      credentials: 'include',
      cache: 'no-store'
    });

    return await res.json();
  }

  async function waitForTelegramPlayer() {
    const user = getTelegramUser();
    if (!user || !user.id) {
      return null;
    }

    for (let i = 0; i < 10; i++) {
      try {
        const player = await fetchTelegramPlayer(user.id);
        if (player && player.id) {
          return player;
        }
      } catch (e) {
        // ignore
      }

      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    return null;
  }

  async function init() {
    if (!isTelegramApp()) {
      return;
    }

    hideOldBlocks();

    const player = await waitForTelegramPlayer();

    if (!player || !player.id) {
      return;
    }

    // У старых игроков ничего не показываем автоматически.
    if (!isNewTelegramPlayer(player)) {
      return;
    }

    // Если email уже есть, тоже не показываем.
    if (player.email && String(player.email).trim() !== '') {
      return;
    }

    createOverlay(player.id);
  }

  window.addEventListener('load', init);
})();