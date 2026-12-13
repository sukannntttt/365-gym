const express = require('express');
const cors = require('cors');
require('dotenv').config({ path: __dirname + '/.env' });

const app = express();
const allowedOrigins = ['https://365fitnessgym.netlify.app', 'https://gym-backend-aukv.onrender.com'];

app.use(cors({
  origin: (origin, cb) => {
    console.log('[CORS DEBUG] Origin received:', JSON.stringify(origin));
    console.log('[CORS DEBUG] Allowed origins:', JSON.stringify(allowedOrigins));
    console.log('[CORS DEBUG] Match:', allowedOrigins.includes(origin));
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
}));

app.options('/api/auth/me', (req, res) => {
  res.sendStatus(200);
});

app.listen(5027, () => console.log('Test server on 5027'));
