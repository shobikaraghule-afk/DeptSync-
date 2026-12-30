import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { initSchema, seedDatabaseIfEmpty, syncApprovedDemoMigration } from './server/db.ts';
import { cleanupDemoExpansionFaculty, syncAcademicExpansionMigration } from './server/academicExpansion.ts';
import { syncLibraryCatalogMigration } from './server/libraryExpansion.ts';
import { requireCsrfProtectionIfCookie } from './server/auth.ts';
import { coreRouter } from './server/routes/core.ts';
import { academicsRouter } from './server/routes/academics.ts';
import { operationsRouter } from './server/routes/operations.ts';
import { extensionsRouter } from './server/routes/extensions.ts';
import { eventsComplaintsRouter } from './server/routes/eventsComplaints.ts';

dotenv.config();

initSchema();
seedDatabaseIfEmpty();
syncApprovedDemoMigration();
const expSummary = syncAcademicExpansionMigration();
if (!expSummary.skipped) {
  console.log(
    `Academic expansion complete: +${expSummary.studentsInserted} demo students, +${expSummary.subjectsInserted} subjects, +${expSummary.timetableInserted} timetable entries across ${expSummary.programmesCovered} programmes.`
  );
}
const facCleanup = cleanupDemoExpansionFaculty();
if (!facCleanup.skipped) {
  console.log(
    `Demo faculty cleanup complete: deleted ${facCleanup.demoFacultyDeleted} DEMO-EXP-FAC accounts, reassigned ${facCleanup.timetableReassigned} timetable rows to existing department faculty, left ${facCleanup.timetableUnassigned} unassigned.`
  );
}
const libCatalog = syncLibraryCatalogMigration();
if (!libCatalog.skipped) {
  console.log(
    `Library catalogue migration complete: +${libCatalog.booksInserted} genuine titles, +${libCatalog.copiesInserted} unique physical copies.`
  );
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self)');
    next();
  });
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', requireCsrfProtectionIfCookie);

  app.use('/api', coreRouter);
  app.use('/api', academicsRouter);
  app.use('/api', operationsRouter);
  app.use('/api', eventsComplaintsRouter);
  app.use('/api', extensionsRouter);

  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    res.status(400).json({ error: message });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DeptSync server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DeptSync server:', err);
  process.exit(1);
});
