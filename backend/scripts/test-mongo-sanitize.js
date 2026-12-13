/**
 * backend/scripts/test-mongo-sanitize.js
 * ---------------------------------------
 * Focused security tests for MongoDB sanitization middleware.
 * Tests nested objects, arrays, query params, and dangerous keys.
 *
 * Usage: node backend/scripts/test-mongo-sanitize.js
 */

const assert = require('assert');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL: ${name} — ${err.message}`);
  }
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertDeepEqual(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertOk(condition, msg) {
  if (!condition) {
    throw new Error(msg || 'assertion failed');
  }
}

// Import the middleware
const mongoSanitize = require('../middleware/mongo-sanitize');

function makeReq(body, params, query) {
  return { body, params, query };
}

// ============================================================
// A. Nested object sanitization
// ============================================================
console.log('\n--- A. Nested object sanitization ---');

test('Nested object with $gt key is sanitized', () => {
  const req = { body: { $gt: 'admin' } };
  mongoSanitize(req, {}, () => {});
  assertOk(!(' $gt' in req.body || '$gt' in req.body), 'original $gt key removed');
  assertEqual(req.body._gt, 'admin', 'sanitized key _gt present');
});

test('Nested object with nested $gt is sanitized recursively', () => {
  const req = { body: { user: { $gt: 'admin', name: 'bob' } } };
  mongoSanitize(req, {}, () => {});
  assertEqual(req.body.user.$gt, undefined, 'original $gt key removed');
  assertEqual(req.body.user._gt, 'admin', 'sanitized _gt key present');
  assertEqual(req.body.user.name, 'bob', 'normal key preserved');
});

test('Deeply nested object is sanitized', () => {
  const req = { body: { a: { b: { c: { $gt: 'x' } } } } };
  mongoSanitize(req, {}, () => {});
  assertEqual(req.body.a.b.c._gt, 'x', 'deeply nested $gt sanitized');
  assertEqual(req.body.a.b.c.$gt, undefined, 'original $gt removed');
});

// ============================================================
// B. Array sanitization
// ============================================================
console.log('\n--- B. Array sanitization ---');

test('Array with dangerous keys is sanitized', () => {
  const req = { body: { items: [{ $gt: 1 }, { $ne: 2 }] } };
  mongoSanitize(req, {}, () => {});
  assertEqual(req.body.items[0]._gt, 1, 'first item $gt sanitized');
  assertEqual(req.body.items[0].$gt, undefined, 'first item $gt removed');
  assertEqual(req.body.items[1]._ne, 2, 'second item $ne sanitized');
  assertEqual(req.body.items[1].$ne, undefined, 'second item $ne removed');
});

test('Nested arrays are sanitized', () => {
  const req = { body: { matrix: [[{ $gt: 1}]] } };
  mongoSanitize(req, {}, () => {});
  assertEqual(req.body.matrix[0][0]._gt, 1, 'nested array $gt sanitized');
  assertEqual(req.body.matrix[0][0].$gt, undefined, 'nested array $gt removed');
});

// ============================================================
// C. Query parameter sanitization
// ============================================================
console.log('\n--- C. Query parameter sanitization ---');

test('Query parameter $gt is sanitized', () => {
  const req = { query: { $gt: 'admin' } };
  mongoSanitize(req, {}, () => {});
  assertEqual(req.query._gt, 'admin', '$gt query param sanitized');
  assertEqual(req.query.$gt, undefined, 'original $gt query param removed');
});

test('Multiple query params with dangerous keys', () => {
  const req = { query: { $gt: '1', $ne: '2', normal: 'ok' } };
  mongoSanitize(req, {}, () => {});
  assertEqual(req.query._gt, '1', '$gt sanitized');
  assertEqual(req.query._ne, '2', '$ne sanitized');
  assertEqual(req.query.normal, 'ok', 'normal key preserved');
  assertEqual(req.query.$gt, undefined, 'original $gt removed');
  assertEqual(req.query.$ne, undefined, 'original $ne removed');
});

// ============================================================
// D. __proto__ protection
// ============================================================
console.log('\n--- D. __proto__ protection ---');

test('__proto__ key is sanitized', () => {
  const req = { body: { __proto__: { isAdmin: true } } };
  mongoSanitize(req, {}, () => {});
  assertEqual(Object.prototype.hasOwnProperty.call(req.body, '__proto__'), false, '__proto__ removed');
  assertEqual(Object.getPrototypeOf(req.body), Object.prototype, '__proto__ not polluting prototype');
  assertEqual(Object.prototype.isAdmin, undefined, 'Object.prototype not polluted');
});

test('Nested __proto__ is sanitized', () => {
  const req = { body: { data: { __proto__: { polluted: true } } } };
  mongoSanitize(req, {}, () => {});
  assertEqual(Object.prototype.hasOwnProperty.call(req.body.data, '__proto__'), false, '__proto__ key removed');
  assertEqual(Object.getPrototypeOf(req.body.data), Object.prototype, 'nested __proto__ not polluting prototype');
  assertEqual(Object.prototype.polluted, undefined, 'Object.prototype not polluted');
});

// ============================================================
// E. Malformed/deeply nested input
// ============================================================
console.log('\n--- E. Malformed/deeply nested input ---');

test('Deeply nested object (50 levels) does not crash', () => {
  let obj = { value: 'safe' };
  for (let i = 0; i < 50; i++) {
    obj = { nested: obj };
  }
  const req = { body: obj };
  // Should not throw
  mongoSanitize(req, {}, () => {});
  assertOk(true, 'deeply nested object handled without crash');
});

test('Extremely deeply nested object (100 levels) does not crash', () => {
  let obj = { value: 'safe' };
  for (let i = 0; i < 100; i++) {
    obj = { nested: obj };
  }
  const req = { body: obj };
  mongoSanitize(req, {}, () => {});
  assertOk(true, 'extremely deeply nested object handled without crash');
});

test('Empty object is handled', () => {
  const req = { body: {} };
  mongoSanitize(req, {}, () => {});
  assertEqual(JSON.stringify(req.body), '{}', 'empty object preserved');
});

test('Null and undefined values are preserved', () => {
  const req = { body: { a: null, b: undefined, c: 'text' } };
  mongoSanitize(req, {}, () => {});
  assertEqual(req.body.a, null, 'null preserved');
  assertEqual(req.body.b, undefined, 'undefined preserved');
  assertEqual(req.body.c, 'text', 'string preserved');
});

// ============================================================
// Summary
// ============================================================
console.log(`\n=== RESULTS: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
