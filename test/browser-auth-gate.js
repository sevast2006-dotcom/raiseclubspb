(function () {

  async function checkSession() {
    try {
      const res = await fetch('./api/email-auth.php?action=session', {
        credentials: 'include',
        cache: 'no-store'
      });

      const data = await res.json();
      return data && data.authenticated;

    } catch (e) {
      return false;
    }
  }

  const isTelegram =
    window.Telegram &&
    window.Telegram.WebApp &&
    window.Telegram.WebApp.initData;

  if (isTelegram) return;

  checkSession().then((ok) => {
    if (!ok) {
      window.location.replace('./login.html');
    }
  });

})();