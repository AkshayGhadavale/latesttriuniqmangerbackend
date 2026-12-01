const Activity = require('../models/Activity');

const clip = (v) => String(v ?? '').slice(0, 300);

// Writes one audit row. Never throws: a logging problem must not block the user's save.
// `o.user` overrides req.user (used at login); with neither, the actor is "System" (scheduled jobs).
async function log(req, o) {
  try {
    const u = o.user || (req && req.user) || null;
    await Activity.create({
      userId: u ? u._id : undefined,
      userEmail: u ? u.email : 'system',
      userName: u ? u.name || '' : 'System',
      action: o.action,
      entity: o.entity || 'project',
      entityId: o.entityId ? String(o.entityId) : undefined,
      entityName: clip(o.entityName),
      summary: clip(o.summary),
      changes: (o.changes || []).slice(0, 60).map((c) => ({ field: clip(c.field), from: clip(c.from), to: clip(c.to) })),
    });
  } catch (e) {
    console.error('Could not write activity log:', e.message);
  }
}

module.exports = { log };
