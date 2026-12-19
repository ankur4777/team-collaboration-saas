/* Incoming call notifications for push and local alerts. */
const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let data;
    try { data = event.data.json(); } catch { return; }
    if (!data || data.type !== 'call-ring' || !validId(data.call_id)) return;
    try {
      const response = await fetch('/api/chats/calls/incoming/', {credentials:'same-origin', cache:'no-store'});
      if (!response.ok) return;
      const calls = await response.json();
      const call = calls.results?.find(item => item.id === data.call_id && item.state === 'ringing');
      if (!call) return;
      await self.registration.showNotification(call.caller || 'TeamWorkspace', {
        body:'Incoming video call', icon:'/call-notification.svg', badge:'/call-notification.svg',
        tag:'teamworkspace-call-' + data.call_id, renotify:false, requireInteraction:true,
        actions:[{action:'accept',title:'Accept'},{action:'decline',title:'Decline'}],
        data:{callId:data.call_id}
      });
    } catch { /* Session or network unavailable. */ }
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const id = event.notification.data?.callId;
  const action = event.action;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const client = windows.find(c => new URL(c.url).origin === self.location.origin);
    if (!validId(id) || !['accept','decline'].includes(action)) {
      return client ? client.focus() : self.clients.openWindow('/');
    }
    if (client) {
      const delivered = await new Promise(resolve => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => {channel.port1.close(); resolve(false);}, 1000);
        channel.port1.onmessage = () => {clearTimeout(timer); channel.port1.close(); resolve(true);};
        client.postMessage({type:'teamworkspace-call-action',callId:id,action}, [channel.port2]);
      });
      if (delivered) return action === 'accept' ? client.focus() : undefined;
    }
    return self.clients.openWindow('/?callAction=' + action + '&callId=' + encodeURIComponent(id));
  })());
});
