import { logError } from './log.js';

// Arbete som görs efter svaret (ARKITEKTUR.md, "Etapp 1", "Glömt lösenord"), så att
// svarstiden inte visar om en adress har ett konto.
const jobs = new Set();

async function runJob(label, job) {
  try {
    await job();
  } catch (error) {
    logError(label, error);
  }
}

// Ett kast loggas och når inte processen.
export function runInBackground(label, job) {
  const running = runJob(label, job);
  jobs.add(running);
  void running.then(() => jobs.delete(running));
}

// Uppfylls när inget jobb pågår, också de som startas under väntan.
export async function backgroundIdle() {
  while (jobs.size > 0) {
    await Promise.all(jobs);
  }
}
