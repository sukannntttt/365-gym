const express = require('express');
const cookieParser = require('cookie-parser');
const csrf = require('csurf');
require('dotenv').config({ path: __dirname + '/.env' });

const app = express();

// Cookie Parser
app.use(cookieParser(process.env.COOKIE_SECRET || 'dev-secret-change-in-production'));

// CSRF
const csrfProtection = csrf({
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 24 * 60 * 60 * 1000,
  },
});

// CSRF Middleware - before routes
app.use((req, res, next) => {
  if (req.originalUrl.startsWith('/api/config/')) {
    return csrfProtection(req, res, () => next());
  }
  csrfProtection(req, res, next);
});

// CSRF Token Header
app.use((req, res, next) => {
  if (req.csrfToken) {
    res.setHeader('X-CSRF-Token', req.csrfToken());
  }
  next();
});

// Test route
app.get('/api/config/csrf', (req, res) => {
  res.json({ csrfToken: req.csrfToken() });
});

app.listen(5023, () => console.log('Test server on 5023'));
