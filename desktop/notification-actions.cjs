'use strict';
const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const xml = value => String(value).replace(/[<>&"']/g, ch => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[ch]));
function callToast(id, caller) {
  if (!validId(id)) throw Error('Invalid call ID');
  return `<toast duration="long" launch="call:${id}:open"><visual><binding template="ToastGeneric"><text>Incoming video call</text><text>${xml(caller)} is calling you.</text></binding></visual><actions><action content="Accept" arguments="call:${id}:accept" activationType="foreground"/><action content="Decline" arguments="call:${id}:decline" activationType="foreground"/></actions><audio silent="true"/></toast>`;
}
function parseActivation(value) {
  if (typeof value !== 'string') return null;
  const match = /^call:([0-9a-f-]+):(open|accept|decline)$/i.exec(value);
  return match && validId(match[1]) ? {callId:match[1], action:match[2].toLowerCase()} : null;
}
module.exports = {validId, callToast, parseActivation};
