/* Call notifications can be delivered by the browser while TeamWorkspace is closed. */
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let data;
    try { data = event.data.json(); } catch { return; }
    if (!data || typeof data.call_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(data.call_id)) return;
    const tag = 'teamworkspace-call-' + data.call_id;
    if (data.type !== 'call-ring') return;
    // Verify the call and the current signed-in workspace before displaying it.
    try {
      const response = await fetch('/api/chats/calls/incoming/', {credentials:'same-origin', cache:'no-store'});
      if (!response.ok) return;
      const calls = await response.json();
      if (!calls.results?.some(call => call.id === data.call_id && call.state === 'ringing')) return;
      await self.registration.showNotification('Incoming TeamWorkspace call', {
        body:'Open TeamWorkspace to answer the call.', tag, renotify:true, requireInteraction:true,
        data:{url:'/'}
      });
    } catch { /* The session or network is unavailable. */ }
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const client = windows.find(c => new URL(c.url).origin === self.location.origin);
    if (client) return client.focus();
    return self.clients.openWindow('/');
  })());
});
