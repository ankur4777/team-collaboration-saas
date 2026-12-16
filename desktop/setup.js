'use strict';
document.getElementById('setup').addEventListener('submit', async event => {
  event.preventDefault();
  const error = document.getElementById('error');
  error.textContent = '';
  try { await window.teamWorkspaceSetup.save(document.getElementById('url').value); }
  catch (e) { error.textContent = e.message || 'Could not connect.'; }
});
