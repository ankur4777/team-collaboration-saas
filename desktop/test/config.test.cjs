'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {workspaceOrigin, sameOrigin} = require('../config.cjs');

test('accepts HTTPS workspaces and local development', () => {
  assert.equal(workspaceOrigin(' https://chat.example.com/ '), 'https://chat.example.com');
  assert.equal(workspaceOrigin('http://localhost:5173'), 'http://localhost:5173');
  assert.equal(workspaceOrigin('http://127.0.0.1:5173'), 'http://127.0.0.1:5173');
});
test('rejects insecure, credentialed and non-root addresses', () => {
  for (const value of ['http://chat.example.com','file:///etc/passwd','https://user:pass@chat.example.com',
      'https://chat.example.com/path','https://chat.example.com/?token=abc','javascript:alert(1)','']) {
    assert.throws(() => workspaceOrigin(value));
  }
});
test('compares full origins including scheme and port', () => {
  assert.equal(sameOrigin('https://chat.example.com/chats', 'https://chat.example.com'), true);
  assert.equal(sameOrigin('https://chat.example.com.evil.test', 'https://chat.example.com'), false);
  assert.equal(sameOrigin('http://chat.example.com', 'https://chat.example.com'), false);
  assert.equal(sameOrigin('https://chat.example.com:444', 'https://chat.example.com'), false);
});
