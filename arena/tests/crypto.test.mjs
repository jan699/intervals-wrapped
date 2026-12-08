import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { encryptSecret, decryptSecret } from '../server/crypto.js';

test('encryptSecret and decryptSecret roundtrip securely', () => {
  const key = crypto.randomBytes(32);
  const original = 'my_super_secret_intervals_api_key_12345';
  const encrypted = encryptSecret(original, key);

  assert.notEqual(encrypted, original);
  assert.equal(encrypted.split('.').length, 3);
  assert.equal(decryptSecret(encrypted, key), original);
});

test('decryptSecret fails with wrong key', () => {
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);
  const encrypted = encryptSecret('secret-key', keyA);

  assert.throws(() => decryptSecret(encrypted, keyB));
});
