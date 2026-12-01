const cron = require('node-cron');
const { run, timeZone } = require('./reminders');
const backup = require('./backup');
const activity = require('./activity');

function startReminders() {
  if (process.env.REMINDERS_ENABLED === 'false') {
    console.log('Reminders are disabled (REMINDERS_ENABLED=false)');
    return;
  }
  const expr = process.env.REMINDER_CRON || '0 9 * * *';
  if (!cron.validate(expr)) {
    console.error(`Invalid REMINDER_CRON "${expr}", reminders not scheduled`);
    return;
  }
  const safeRun = async () => {
    try {
      const r = await run();
      if (r.pending) console.log('Reminders:', JSON.stringify(r));
    } catch (e) {
      console.error('Reminder run failed:', e.message);
    }
  };
  cron.schedule(expr, safeRun, { timezone: timeZone() });
  // Catch-up run shortly after start, in case the server was off at the scheduled time.
  setTimeout(safeRun, 30000).unref();
  console.log(`Reminders scheduled: "${expr}" (${timeZone()})`);
}

function startBackups() {
  if (process.env.BACKUP_ENABLED === 'false') {
    console.log('Automatic backups are disabled (BACKUP_ENABLED=false)');
    return;
  }
  const expr = process.env.BACKUP_CRON || '0 2 * * *';
  if (!cron.validate(expr)) {
    console.error(`Invalid BACKUP_CRON "${expr}", backups not scheduled`);
    return;
  }
  const safeRun = async () => {
    try {
      const r = await backup.runBackup();
      console.log(`Backup saved: ${r.name} (${r.projects} projects)`);
      await activity.log(null, {
        action: 'backup', entity: 'system', entityName: r.name, summary: `Automatic daily backup (${r.projects} projects)`,
      });
    } catch (e) {
      console.error('Backup failed:', e.message);
    }
  };
  cron.schedule(expr, safeRun, { timezone: backup.tz() });
  // If the newest backup is older than 26 hours (server was off), make one shortly after start.
  setTimeout(() => {
    const newest = backup.list()[0];
    if (!newest || Date.now() - newest.modified.getTime() > 26 * 3600 * 1000) safeRun();
  }, 60000).unref();
  console.log(`Backups scheduled: "${expr}" (${backup.tz()}), keeping ${backup.keepDays()} days in ${backup.backupDir()}`);
}

function start() {
  startReminders();
  startBackups();
}

module.exports = { start };
