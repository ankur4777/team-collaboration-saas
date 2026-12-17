'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {callToast, parseActivation} = require('../notification-actions.cjs');
const id = '12345678-1234-1234-1234-123456789abc';
test('Windows toast offers safe call actions', () => {
  const toast = callToast(id, 'A & <B>');
  assert.match(toast, /A &amp; &lt;B&gt;/);
  assert.ok(toast.includes('call:' + id + ':accept'));
  assert.ok(toast.includes('call:' + id + ':decline'));
  assert.deepEqual(parseActivation('call:' + id + ':accept'), {callId:id,action:'accept'});
  assert.equal(parseActivation('call:bad:accept'), null);
  assert.throws(() => callToast('bad', 'name'));
});
