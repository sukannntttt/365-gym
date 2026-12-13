const express = require('express');
const router = express.Router();
const WorkoutPlan = require('../models/WorkoutPlan');
const { requireActiveMembership } = require('../middleware/membership');

// Paid membership required for all workout plan routes
router.use(requireActiveMembership);

// get all plans
router.get('/', async (req, res) => {
  const list = await WorkoutPlan.find();
  res.json(list);
});

// get plans by goal
router.get('/:goal', async (req, res) => {
  const list = await WorkoutPlan.find({ goal: req.params.goal });
  res.json(list);
});

module.exports = router;