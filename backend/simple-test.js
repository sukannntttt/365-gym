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

// Helmet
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

// CORS
const allowedOrigins = ['http://localhost:5500', 'http://127.0.0.1:5500'];
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
}));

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

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/diet', require('./routes/diet'));
app.use('/api/workout', require('./routes/workout'));
app.use('/api/workout-log', require('./routes/workoutLog'));
app.use('/api/progress', require('./routes/progress'));
app.use('/api/bmi', require('./routes/bmi'));
app.use('/api/seed', require('./routes/seed'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/admin', require('./routes/admin-payments'));
app.use('/api/payment', require('./routes/payment'));
app.use('/api/qr', require('./routes/qr'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/athlete', require('./routes/athlete'));
app.use('/api/config', require('./routes/config'));

// 404
app.use(notFound);
app.use(errorHandler);

async function start() {
  await connectDB();
  const server = app.listen(5021, () => console.log('Server on 5021'));
}
start();
