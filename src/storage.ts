// library.json in the same schema as the macOS app. No `vscode` import.
import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { decodeLibrary, emptyLibrary, Library } from './library';

/** Throws when the file is missing or unreadable. */
export async function readLibrary(file: string): Promise<Library> {
  return decodeLibrary(JSON.parse(await fs.readFile(file, 'utf8')));
}

/** A file that cannot be decoded is moved aside instead of being overwritten on the next save. */
export async function loadLibrary(file: string): Promise<Library> {
  let text: string;
  try { text = await fs.readFile(file, 'utf8'); } catch { return emptyLibrary(); }
  try {
    return decodeLibrary(JSON.parse(text));
  } catch {
    await fs.rename(file, `${file}.broken-${Math.floor(Date.now() / 1000)}`);
    return emptyLibrary();
  }
}

/** Atomic: write a temp file, then rename over the old one. */
export async function saveLibrary(file: string, lib: Library): Promise<void> {
  await fs.mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(lib, null, 2) + '\n');
  await fs.rename(tmp, file);
}
