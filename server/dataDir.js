import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Runtime data directory (database, settings, attachments, WhatsApp session).
 * - Desktop app (Electron) sets BOITEMEIL_DATA_DIR to %APPDATA%\BoiteMail\data.
 * - CLI/server mode defaults to server/data next to this file.
 */
const override = (process.env.BOITEMEIL_DATA_DIR || '').trim();
export const DATA_DIR = override ? path.resolve(override) : path.join(__dirname, 'data');
