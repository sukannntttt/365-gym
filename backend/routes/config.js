const express = require('express');
const router = express.Router();

router.get('/oauth', (req, res) => {
  res.json({
    googleClientId: process.env.GOOGLE_CLIENT_ID,
  });
});

router.get('/csrf', (req, res) => {
  res.json({
    csrfToken: req.csrfToken ? req.csrfToken() : null,
  });
});

module.exports = router;