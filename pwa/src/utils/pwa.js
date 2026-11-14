export function formatBuildTime(isoString) {
  if (!isoString) return 'Onbekend';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return 'Onbekend';
    return new Intl.DateTimeFormat('nl-NL', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return isoString;
  }
}

export async function refreshApp() {
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        await reg.update();
        const newWorker = reg.installing || reg.waiting;
        if (newWorker) {
          await new Promise((resolve) => {
            const onState = () => {
              if (newWorker.state === 'installed' || newWorker.state === 'activated') {
                newWorker.removeEventListener('statechange', onState);
                resolve();
              }
            };
            newWorker.addEventListener('statechange', onState);
            setTimeout(resolve, 2000);
          });
        }
      }
    }
  } catch (err) {
    console.warn('Service worker update check failed:', err);
  }

  window.location.reload();
}

