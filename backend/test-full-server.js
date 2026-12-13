const express = require('express');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const csrf = require('csurf');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('./middleware/mongo-sanitize');
const hpp = require('hpp');
require('dotenv').config({ path: __dirname + '/.env' });

const connectDB = require('./config/db');
const { notFound, errorHandler } = require('./middleware/error');
const { authLimiter, publicLimiter, userLimiter, adminLimiter } = require('./middleware/rateLimit');
const { requireActiveMembership } = require('./middleware/membership');

const app = express();
app.set('trust proxy', 1);

// CORS - Production URLs: https://365fitnessgym.netlify.app (and www)
// Set CORS_ORIGINS in production environment
// CORS MUST come before helmet to properly handle preflight requests
const corsOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

if (process.env.NODE_ENV === 'production' && corsOrigins.length === 0) {
  throw new Error('CORS_ORIGINS must be set in production. Set it to a comma-separated list of allowed origins (e.g., "https://example.com,https://www.example.com")');
}

const allowedOrigins = corsOrigins.length > 0
  ? corsOrigins
  : ['http://localhost:5500', 'http://127.0.0.1:5500']; // dev fallback only

console.log('Allowed origins:', JSON.stringify(allowedOrigins));

app.use(cors({
  origin: (origin, cb) => {
    console.log('>>> [CORS DEBUG] Origin received:', JSON.stringify(origin));
    console.log('>>> [CORS DEBUG] Allowed origins:', JSON.stringify(allowedOrigins));
    console.log('>>> [CORS DEBUG] Match:', allowedOrigins.includes(origin));
    if (!origin) return cb(null, true); // allow non-browser (curl, mobile)
    const match = allowedOrigins.includes(origin);
    if (match) return cb(null, true);
    return cb(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
}));

// Helmet (after CORS for proper preflight handling)
app.use(helmet());
app.use(helmet.contentSecurityPolicy({
  directives: {
    defaultSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'https:'],
    scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
    connectSrc: ["'self'", process.env.BACKEND_URL || 'https://gym-backend-aukv.onrender.com'],
  },
}));
app.use(helmet.referrerPolicy({ policy: 'strict-origin-when-cross-origin' }));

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

// CSRF Middleware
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

// Request size
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Sanitization
app.use(mongoSanitize);
app.use(hpp());

// Rate limiting
app.use('/api/auth', authLimiter);
app.use('/api/diet', publicLimiter);
app.use('/api/bmi', publicLimiter);
app.use('/api/analytics', publicLimiter);
app.use('/api/workout', userLimiter);
app.use('/api/workout-log', userLimiter);
app.use('/api/progress', userLimiter);
app.use('/api/athlete', userLimiter);
app.use('/api/payment', userLimiter);
app.use('/api/admin', adminLimiter);

// Config endpoint (no auth required)
app.get('/api/config/csrf', (req, res) => {
  res.json({ csrfToken: req.csrfToken ? req.csrfToken() : null });
});

// 404
app.use(notFound);
app.use(errorHandler);

async function start() {
  await connectDB();
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`Server running on ${PORT}`));
}
start();
