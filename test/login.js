(function () {
  const emailEl = document.getElementById('email');
  const codeEl = document.getElementById('code');
  const codeBlock = document.getElementById('codeBlock');
  const msgEl = document.getElementById('msg');
  const sendBtn = document.getElementById('sendCodeBtn');
  const verifyBtn = document.getElementById('verifyCodeBtn');

  function setMsg(text, type = '') {
    msgEl.textContent = text || '';
    msgEl.className = 'msg' + (type ? ' ' + type : '');
  }

  async function checkSessionAndRedirect() {
    try {
      const res = await fetch('./api/email-auth.php?action=session', {
        credentials: 'include',
        cache: 'no-store'
      });

      const data = await res.json();

      if (data && data.authenticated) {
        window.location.replace('./');
      }
    } catch (e) {
      // ignore
    }
  }

  async function sendCode() {
    const email = (emailEl.value || '').trim();

    if (!email) {
      setMsg('Введите email', 'error');
      return;
    }

    sendBtn.disabled = true;
    setMsg('');

    try {
      const res = await fetch('./api/email-auth.php?action=send_login_code', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email })
      });

      const data = await res.json();

      if (!res.ok) {
        setMsg(data.error || 'Не удалось отправить код', 'error');
        return;
      }

      codeBlock.style.display = 'block';
      setMsg(data.message || 'Код отправлен', 'ok');
      codeEl.focus();
    } catch (e) {
      setMsg('Ошибка сети', 'error');
    } finally {
      sendBtn.disabled = false;
    }
  }

  async function verifyCode() {
    const email = (emailEl.value || '').trim();
    const code = (codeEl.value || '').trim();

    if (!email || !code) {
      setMsg('Введите email и код', 'error');
      return;
    }

    verifyBtn.disabled = true;
    setMsg('');

    try {
      const res = await fetch('./api/email-auth.php?action=verify_login_code', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email, code })
      });

      const data = await res.json();

      if (!res.ok) {
        setMsg(data.error || 'Ошибка входа', 'error');
        return;
      }

      setMsg('Успешный вход. Перенаправляем…', 'ok');
      setTimeout(() => {
        window.location.replace('./');
      }, 250);
    } catch (e) {
      setMsg('Ошибка сети', 'error');
    } finally {
      verifyBtn.disabled = false;
    }
  }

  if (sendBtn) {
    sendBtn.addEventListener('click', sendCode);
  }

  if (verifyBtn) {
    verifyBtn.addEventListener('click', verifyCode);
  }

  checkSessionAndRedirect();
})();