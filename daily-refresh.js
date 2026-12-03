// Reload on the next local calendar day when the app can safely leave its view.
window.startDailyRefresh = ({ key, canReload, reload }) => {
  const dateKey = () => new Date().toLocaleDateString('sv-SE');
  const edited = new Set();
  let lastDay;
  try { lastDay = localStorage.getItem(key); } catch {}

  function mark(day) {
    lastDay = day;
    try { localStorage.setItem(key, day); } catch {}
  }
  if (!lastDay) mark(dateKey());

  function check() {
    if (document.hidden || navigator.onLine === false || lastDay === dateKey()) return;
    for (const field of edited) {
      if (!field.isConnected) edited.delete(field);
    }
    if (edited.size || !canReload()) return;
    mark(dateKey());
    void reload();
  }

  function noteEdit(event) {
    const field = event.target;
    if (field.matches('textarea, [contenteditable="true"], form select, form input:not([type="search"]), input[type="file"], input:not([type])')) {
      edited.add(field);
    }
  }

  document.addEventListener('input', noteEdit);
  document.addEventListener('change', noteEdit);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', check);
  window.addEventListener('online', check);
  setInterval(check, 60_000);
};
