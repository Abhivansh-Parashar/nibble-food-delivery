import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { comparePassword, hashPassword } from '../services/authService.js';
import { User } from '../models/User.js';

const importFresh = async (specifier) => {
  const unique = `${specifier}?cache=${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return import(unique);
};

test('password hashing and verification works for secure user credentials', async () => {
  const hash = await hashPassword('StrongPass123');
  assert.notEqual(hash, 'StrongPass123');
  assert.equal(await comparePassword('StrongPass123', hash), true);
  assert.equal(await comparePassword('WrongPass456', hash), false);
});
test('user JSON never serializes a password hash', () => {
  const user = new User({
    name: 'Serialization Test',
    email: 'serialization@example.test',
    passwordHash: 'not-a-real-password-hash',
    role: 'customer'
  });
  assert.equal(user.toJSON().passwordHash, undefined);
});

test('mock test payments require explicit opt-in', async () => {
  const previous = process.env.ENABLE_TEST_PAYMENTS;
  try {
    process.env.NODE_ENV = 'test';
    process.env.ENABLE_TEST_PAYMENTS = 'false';
    const disabled = await importFresh('../config/env.js');
    assert.equal(disabled.env.ENABLE_TEST_PAYMENTS, false);

    process.env.ENABLE_TEST_PAYMENTS = 'true';
    const enabled = await importFresh('../config/env.js');
    assert.equal(enabled.env.ENABLE_TEST_PAYMENTS, true);
  } finally {
    if (previous === undefined) delete process.env.ENABLE_TEST_PAYMENTS;
    else process.env.ENABLE_TEST_PAYMENTS = previous;
  }
});

test('the API can boot in test mode when Mongo is not configured locally', async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-secret-123456789012345678901234567890';
  process.env.MONGO_URI = '';

  const { createApp } = await importFresh('../app.js');
  const app = createApp({ to: () => ({ emit() {} }) });

  const response = await request(app).get('/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
});
