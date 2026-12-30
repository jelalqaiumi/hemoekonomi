import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.dirname(SERVER_DIR);

const DATA_DIR_NAME = 'hemochekonomi';
const DATABASE_DIR_NAME = 'databas';

export function getDatabaseFilePath() {
  const override = process.env.HEMOCHEKONOMI_DB_FILE;
  if (typeof override === 'string' && override.trim() !== '') {
    return override;
  }
  // Node sätter NODE_TEST_CONTEXT i varje process under node --test, och en
  // server som ett test startar ärver den.
  if (process.env.NODE_TEST_CONTEXT !== undefined) {
    throw new Error('Testerna får inte öppna den riktiga databasen. Sätt HEMOCHEKONOMI_DB_FILE.');
  }
  const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, DATA_DIR_NAME, DATABASE_DIR_NAME);
}

export function getWebDir() {
  return path.join(SRC_DIR, 'web');
}

export function getCoreDir() {
  return path.join(SRC_DIR, 'core');
}

export function getArticleDir() {
  return path.join(SRC_DIR, 'artiklar');
}

export function getGlossaryDir() {
  return path.join(SRC_DIR, 'ordlista');
}

export function getChecklistDir() {
  return path.join(SRC_DIR, 'checklistor');
}

export function getTipDir() {
  return path.join(SRC_DIR, 'spartips');
}

export function getImageDir() {
  return path.join(SRC_DIR, 'web', 'bilder');
}
