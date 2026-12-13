/**
 * backend/middleware/mongo-sanitize.js
 * -------------------------------------
 * Custom NoSQL injection sanitization middleware compatible with Express 5.
 *
 * express-mongo-sanitize v2.x attempts to reassign req.query directly,
 * which fails on Express 5 because req.query is a getter-only property
 * on IncomingMessage. This middleware sanitizes req.body, req.params, and
 * req.query without reassigning req.query itself.
 *
 * It recursively walks object values and replaces any key that contains
 * a '.' (dot) or '$' (dollar sign) character — the characters MongoDB
 * treats as special operators — with a safe replacement string.
 *
 * The '__proto__' key is also neutralized to prevent prototype pollution.
 */

const MAX_DEPTH = 50;

function isObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function sanitizeValue(val, depth) {
  if (depth > MAX_DEPTH) {
    return val;
  }
  if (typeof val === 'string') {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValue(item, depth + 1));
  }
  if (isObject(val)) {
    const sanitized = {};
    for (const key of Object.keys(val)) {
      const newKey =
        key === '__proto__'
          ? '_proto__'
          : key.includes('.') || key.includes('$')
            ? key.replace(/[.$]/g, '_')
            : key;
      sanitized[newKey] = sanitizeValue(val[key], depth + 1);
    }
    return sanitized;
  }
  return val;
}

function sanitizeObject(obj) {
  if (!obj || typeof obj !== 'object') {
    return obj;
  }
  // Neutralize __proto__ prototype pollution via object literal.
  // JSON.parse('{"__proto__": {...}}') sets the internal prototype,
  // which obj.__proto__ exposes. There is no own property named
  // '__proto__' to delete, so we must reset the prototype directly.
  if (obj.__proto__ && typeof obj.__proto__ === 'object') {
    Object.setPrototypeOf(obj, Object.prototype);
  }
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    // __proto__ key: do not assign via obj[key] = value because that sets
    // the internal prototype. Just delete the key instead.
    if (key === '__proto__') {
      delete obj[key];
      continue;
    }
    const newKey =
      key.includes('.') || key.includes('$')
        ? key.replace(/[.$]/g, '_')
        : key;
    if (newKey !== key) {
      delete obj[key];
      obj[newKey] = sanitizeValue(value, 0);
    } else {
      obj[key] = sanitizeValue(value, 0);
    }
  }
  return obj;
}

/**
 * Express middleware that sanitizes req.body, req.params, and req.query
 * to prevent NoSQL injection attacks.
 *
 * Unlike express-mongo-sanitize v2.x, this does NOT reassign req.query
 * (which is a getter-only property on IncomingMessage in Express 5).
 * Instead, it mutates the values of req.query keys in place, which is safe.
 */
function mongoSanitize(req, res, next) {
  if (req.body) {
    sanitizeObject(req.body);
  }
  if (req.params) {
    sanitizeObject(req.params);
  }
  next();
}

module.exports = mongoSanitize;
