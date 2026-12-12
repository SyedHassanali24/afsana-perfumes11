const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../validation/schemas');

test('staff email verification schemas accept real six-digit OTPs and 64-char hex tokens', () => {
  assert.equal(S.forgotPasswordVerifyBody.safeParse({ email: 'owner@example.com', otp: '123456' }).success, true);
  assert.equal(S.forgotPasswordResetBody.safeParse({ email: 'owner@example.com', resetToken: 'a'.repeat(64), password: 'Password123' }).success, true);
  assert.equal(S.loginTwoFactorVerifyBody.safeParse({
    email: 'owner@example.com',
    challengeId: 'a'.repeat(64),
    otp: '123456',
    deviceId: 'device-id-01234567890123456789',
  }).success, true);
});

test('staff email verification schemas reject malformed OTPs and challenge tokens', () => {
  assert.equal(S.forgotPasswordVerifyBody.safeParse({ email: 'owner@example.com', otp: '12ab56' }).success, false);
  assert.equal(S.loginTwoFactorVerifyBody.safeParse({
    email: 'owner@example.com',
    challengeId: 'not-a-hex-challenge',
    otp: '123456',
    deviceId: 'device-id-01234567890123456789',
  }).success, false);
});

test('staff accounts can be created with username and password without email', () => {
  const result = S.staffCreate.safeParse({
    name: 'Sales Agent', username: 'sales.agent', roleId: 'a'.repeat(24), password: 'AgentPassword123',
  });
  assert.equal(result.success, true);
});

test('staff accounts accept optional email but reject a malformed supplied email', () => {
  const base = { name: 'Sales Agent', username: 'sales.agent', roleId: 'a'.repeat(24) };
  assert.equal(S.staffCreate.safeParse({ ...base, email: 'agent@example.com' }).success, true);
  assert.equal(S.staffCreate.safeParse({ ...base, email: 'not-an-email' }).success, false);
});

test('privileged login verification accepts the username when an employee has no email', () => {
  assert.equal(S.loginTwoFactorVerifyBody.safeParse({
    email: 'sales.agent',
    challengeId: 'a'.repeat(64),
    otp: '123456',
    deviceId: 'device-id-01234567890123456789',
  }).success, true);
});

test('staff password reset accepts username or email identifiers at every step', () => {
  assert.equal(S.forgotPasswordRequestBody.safeParse({ email: 'sales.agent' }).success, true);
  assert.equal(S.forgotPasswordVerifyBody.safeParse({ email: 'sales.agent', otp: '123456' }).success, true);
  assert.equal(S.forgotPasswordResetBody.safeParse({
    email: 'sales.agent',
    resetToken: 'a'.repeat(64),
    password: 'AgentPassword123',
  }).success, true);
});
