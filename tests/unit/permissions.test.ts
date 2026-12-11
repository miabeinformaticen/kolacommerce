import assert from 'node:assert/strict';
import test from 'node:test';
import { canAccessStore, hasPermission } from '../../src/services/permissions.ts';

test('owner scope includes any store', () => {
  assert.equal(canAccessStore('owner', [], 999), true);
});

test('non-owner requires an explicit store assignment', () => {
  assert.equal(canAccessStore('manager', [], 10), false);
  assert.equal(canAccessStore('cashier', [10], 10), true);
  assert.equal(canAccessStore('cashier', [10], 11), false);
});

test('unscoped checks remain usable for company-level endpoints', () => {
  assert.equal(canAccessStore('manager', [], undefined), true);
});

test('unknown roles do not inherit permissions', () => {
  assert.equal(hasPermission('unknown', [], 'finance.read'), false);
});
