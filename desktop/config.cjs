'use strict';
function workspaceOrigin(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Enter a valid workspace URL.');
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('Enter a valid workspace URL.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash ||
      (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error('Use the workspace HTTPS address, such as https://chat.example.com.');
  }
  return url.origin;
}
function sameOrigin(value, origin) {
  try { return !!origin && new URL(value).origin === origin; } catch { return false; }
}
module.exports = {workspaceOrigin, sameOrigin};
