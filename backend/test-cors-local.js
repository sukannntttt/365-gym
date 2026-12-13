const express = require('express');
const cors = require('cors');

const app = express();
const allowedOrigins = ['https://365fitnessgym.netlify.app', 'https://gym-backend-aukv.onrender.com'];

app.use(cors({
  origin: (origin, cb) => {
    console.log('Origin received:', JSON.stringify(origin));
    console.log('Allowed origins:', JSON.stringify(allowedOrigins));
    console.log('Match:', allowedOrigins.includes(origin));
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
}));

app.options('/api/auth/me', (req, res) => {
  res.sendStatus(200);
});

app.listen(5026, () => console.log('Test server on 5026'));
