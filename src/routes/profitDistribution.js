const express = require('express');
const mongoose = require('mongoose');
const Project = require('../models/Project');
const ProfitDistribution = require('../models/ProfitDistribution');
const User = require('../models/User');
const { requireRole } = require('../middleware/auth');
const asyncH = require('../middleware/async');
const activity = require('../services/activity');
const { totals, inr } = require('../services/diff');

const router = express.Router();

function validId(req, res, next) {
  const id = req.params.id || req.params.projectId;
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: 'Invalid id' });
  next();
}

// Helper to compute project profit and available profit for distribution
async function computeProjectProfit(projectId) {
  const project = await Project.findById(projectId).lean();
  if (!project) return null;
  const t = totals(project);
  // Sum ALL distributions to get total already allocated
  const allDistributions = await ProfitDistribution.find({ projectId }).lean();
  const alreadyAllocated = allDistributions.reduce((sum, d) => sum + (d.totalAllocated || 0), 0);
  const availableProfit = Math.max(0, t.profit - alreadyAllocated);
  return {
    project,
    profit: t.profit,
    value: t.value,
    received: t.received,
    expenses: t.expenses,
    alreadyAllocated,
    availableProfit,
  };
}

// GET /api/profit-distribution - Get all distributions (for dashboard)
router.get('/', requireRole('member'), asyncH(async (_req, res) => {
  const distributions = await ProfitDistribution.find().sort({ createdAt: -1 }).lean();
  res.json(distributions);
}));

// GET /api/profit-distribution/:projectId - Get distribution history for a project
router.get('/:projectId', requireRole('member'), validId, asyncH(async (req, res) => {
  const projectId = req.params.projectId;
  const project = await Project.findById(projectId).lean();
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const distributions = await ProfitDistribution.find({ projectId }).sort({ createdAt: -1 }).lean();
  const profitInfo = await computeProjectProfit(projectId);

  res.json({
    project: { _id: project._id, name: project.name },
    profitInfo,
    distributions,
    members: project.members || [],
  });
}));

// GET /api/profit-distribution/:projectId/available - Get available profit for distribution
router.get('/:projectId/available', requireRole('member'), validId, asyncH(async (req, res) => {
  const profitInfo = await computeProjectProfit(req.params.projectId);
  if (!profitInfo) return res.status(404).json({ error: 'Project not found' });
  res.json(profitInfo);
}));

// POST /api/profit-distribution - Create a new distribution (admin only)
router.post('/', requireRole('admin'), asyncH(async (req, res) => {
  const { projectId, allocations, notes } = req.body;
  if (!projectId || !mongoose.isValidObjectId(projectId)) {
    return res.status(400).json({ error: 'Valid projectId is required' });
  }
  if (!allocations || !Array.isArray(allocations) || allocations.length === 0) {
    return res.status(400).json({ error: 'At least one allocation is required' });
  }

  const profitInfo = await computeProjectProfit(projectId);
  if (!profitInfo) return res.status(404).json({ error: 'Project not found' });

  // Validate each allocation
  let totalAllocated = 0;
  const processedAllocations = [];

  for (const alloc of allocations) {
    if (!alloc.userId || !mongoose.isValidObjectId(alloc.userId)) {
      return res.status(400).json({ error: 'Each allocation must have a valid userId' });
    }
    const user = await User.findById(alloc.userId).lean();
    if (!user) return res.status(404).json({ error: `User ${alloc.userId} not found` });

    const type = alloc.type;
    const value = Number(alloc.value) || 0;
    if (!['percentage', 'fixed'].includes(type)) {
      return res.status(400).json({ error: 'Allocation type must be "percentage" or "fixed"' });
    }
    if (value <= 0) {
      return res.status(400).json({ error: 'Allocation value must be positive' });
    }
    if (type === 'percentage' && value > 100) {
      return res.status(400).json({ error: 'Percentage cannot exceed 100%' });
    }

    let allocatedAmount = 0;
    if (type === 'percentage') {
      allocatedAmount = Math.round((profitInfo.availableProfit * value) / 100);
    } else {
      allocatedAmount = value;
    }

    if (allocatedAmount <= 0) {
      return res.status(400).json({ error: 'Allocation results in zero amount' });
    }

    totalAllocated += allocatedAmount;
    processedAllocations.push({
      userId: user._id,
      userName: user.name,
      userEmail: user.email,
      type,
      value,
      allocatedAmount,
      paidAmount: 0,
      pendingAmount: allocatedAmount,
      status: 'pending',
      notes: alloc.notes || '',
    });
  }

  // Check total allocated doesn't exceed available profit
  if (totalAllocated > profitInfo.availableProfit) {
    return res.status(400).json({
      error: `Total allocated (${inr(totalAllocated)}) exceeds available profit (${inr(profitInfo.availableProfit)})`,
    });
  }

  const unallocatedProfit = profitInfo.availableProfit - totalAllocated;

  const distribution = await ProfitDistribution.create({
    projectId,
    projectName: profitInfo.project.name,
    projectProfit: profitInfo.profit,
    projectValue: profitInfo.value,
    projectReceived: profitInfo.received,
    projectExpenses: profitInfo.expenses,
    allocations: processedAllocations,
    totalAllocated,
    totalPaid: 0,
    totalPending: totalAllocated,
    unallocatedProfit,
    notes: notes || '',
    createdBy: req.user._id,
  });

  await activity.log(req, {
    action: 'create',
    entity: 'profit-distribution',
    entityId: distribution._id,
    entityName: profitInfo.project.name,
    summary: `Created profit distribution: ${inr(totalAllocated)} allocated to ${allocations.length} member(s)`,
  });

  res.status(201).json(distribution);
}));

// PUT /api/profit-distribution/:id - Update allocation (add payment, modify notes)
router.put('/:id', requireRole('admin'), validId, asyncH(async (req, res) => {
  const { allocations, notes } = req.body;

  const distribution = await ProfitDistribution.findById(req.params.id);
  if (!distribution) return res.status(404).json({ error: 'Distribution not found' });

  // If allocations provided, update them (for adding payments)
  if (allocations && Array.isArray(allocations)) {
    let totalPaid = 0;
    let totalPending = 0;

    for (const alloc of allocations) {
      const existing = distribution.allocations.id(alloc._id);
      if (!existing) continue;

      // Allow updating paidAmount and notes only
      if (alloc.paidAmount !== undefined) {
        const newPaid = Math.max(0, Number(alloc.paidAmount) || 0);
        if (newPaid > existing.allocatedAmount) {
          return res.status(400).json({ error: `Paid amount cannot exceed allocated amount for ${existing.userName}` });
        }
        existing.paidAmount = newPaid;
        existing.pendingAmount = existing.allocatedAmount - newPaid;
        existing.status = newPaid === 0 ? 'pending' : (newPaid >= existing.allocatedAmount ? 'paid' : 'partial');
      }
      if (alloc.notes !== undefined) {
        existing.notes = alloc.notes;
      }

      totalPaid += existing.paidAmount;
      totalPending += existing.pendingAmount;
    }

    distribution.totalPaid = totalPaid;
    distribution.totalPending = totalPending;
  }

  if (notes !== undefined) {
    distribution.notes = notes;
  }

  await distribution.save();

  await activity.log(req, {
    action: 'update',
    entity: 'profit-distribution',
    entityId: distribution._id,
    entityName: distribution.projectName,
    summary: 'Updated profit distribution',
  });

  res.json(distribution);
}));

// POST /api/profit-distribution/:projectId/members - Add member to project
router.post('/:projectId/members', requireRole('admin'), validId, asyncH(async (req, res) => {
  const { userId } = req.body;
  if (!userId || !mongoose.isValidObjectId(userId)) {
    return res.status(400).json({ error: 'Valid userId is required' });
  }

  const project = await Project.findById(req.params.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const user = await User.findById(userId).lean();
  if (!user) return res.status(404).json({ error: 'User not found' });

  // Check if already a member
  const exists = project.members?.some(m => String(m.userId) === String(userId));
  if (exists) {
    return res.status(409).json({ error: 'User is already a member of this project' });
  }

  project.members = project.members || [];
  project.members.push({
    userId: user._id,
    name: user.name,
    email: user.email,
    addedAt: new Date(),
  });

  await project.save();

  await activity.log(req, {
    action: 'update',
    entity: 'project',
    entityId: project._id,
    entityName: project.name,
    summary: `Added member ${user.name} (${user.email}) to project`,
  });

  res.json({ members: project.members });
}));

// DELETE /api/profit-distribution/:projectId/members/:userId - Remove member from project
router.delete('/:projectId/members/:userId', requireRole('admin'), asyncH(async (req, res) => {
  const { projectId, userId } = req.params;
  if (!mongoose.isValidObjectId(projectId) || !mongoose.isValidObjectId(userId)) {
    return res.status(400).json({ error: 'Invalid id' });
  }

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ error: 'Project not found' });

  project.members = (project.members || []).filter(m => String(m.userId) !== String(userId));
  await project.save();

  await activity.log(req, {
    action: 'update',
    entity: 'project',
    entityId: project._id,
    entityName: project.name,
    summary: `Removed member from project`,
  });

  res.json({ members: project.members });
}));

// DELETE /api/profit-distribution/:id - Delete a distribution (admin only)
router.delete('/:id', requireRole('admin'), validId, asyncH(async (req, res) => {
  const distribution = await ProfitDistribution.findById(req.params.id);
  if (!distribution) return res.status(404).json({ error: 'Distribution not found' });

  await distribution.deleteOne();

  await activity.log(req, {
    action: 'delete',
    entity: 'profit-distribution',
    entityId: distribution._id,
    entityName: distribution.projectName,
    summary: `Deleted profit distribution`,
  });

  res.json({ ok: true });
}));

module.exports = router;