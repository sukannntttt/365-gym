const express = require('express');
const cors = require('cors');
require('dotenv').config({ path: __dirname + '/.env' });

const corsOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const allowedOrigins = corsOrigins.length > 0
  ? corsOrigins
  : ['http://localhost:5500', 'http://127.0.0.1:5500'];

console.log('Allowed origins at startup:', JSON.stringify(allowedOrigins));

const app = express();

app.use(cors({
  origin: (origin, cb) => {
    console.log('>>> [CORS DEBUG] Origin received:', JSON.stringify(origin));
    console.log('>>> [CORS DEBUG] Allowed origins:', JSON.stringify(allowedOrigins));
    console.log('>>> [CORS DEBUG] Origin type:', typeof origin);
    console.log('>>> [CORS DEBUG] Origin length:', origin ? origin.length : 'null');
    console.log('>>> [CORS DEBUG] Allowed origins:', allowedOrigins.map(o => ({ val: o, len: o.length })));
    if (!origin) return cb(null, true);
    const match = allowedOrigins.includes(origin);
    console.log('>>> [CORS DEBUG] Match:', match);
    if (match) return cb(null, true);
    return cb(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
}));

app.options('/api/auth/me', (req, res) => {
  res.sendStatus(200);
});

app.listen(5029, () => console.log('Test server on 5029'));
