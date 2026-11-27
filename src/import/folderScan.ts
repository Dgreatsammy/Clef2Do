// Lists the MusicXML files inside a folder the user chose (D-091). The app never sees anything the user did not
// pick: a folder arrives either as a directory handle from showDirectoryPicker or as the file list a browser hands
// over for <input webkitdirectory>. Both paths apply the same caps, so a huge folder cannot freeze the page.
import { MAX_FILE_SIZE_BYTES } from './readFile.ts';

export const FOLDER_EXTENSIONS = ['.mxl', '.musicxml', '.xml'] as const;
/** Most supported files listed. More are counted but not listed. */
export const MAX_FOLDER_RESULTS = 200;
/** Most files and folders looked at in total, so a folder of a million photos stops early. */
export const MAX_FOLDER_VISITS = 5000;
/** Deepest sub-folder looked into. The chosen folder is depth 0. */
export const MAX_FOLDER_DEPTH = 8;

export interface FolderFile {
  /** Path inside the chosen folder, with "/" separators. */
  path: string;
  file: File;
}

export interface FolderScan {
  files: FolderFile[];
  /** Supported files left out because the list was full, a file was too large, or the scan stopped early. */
  omitted: number;
  /** True when the scan stopped early because the folder was too large to look through. */
  stoppedEarly: boolean;
}

export function isSupportedName(name: string): boolean {
  const lower = name.toLowerCase();
  return FOLDER_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Folders that hold software, not music, and hidden ones. */
function skipFolder(name: string): boolean {
  return name.startsWith('.') || name === 'node_modules';
}

function byPath(a: FolderFile, b: FolderFile): number {
  return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
}

/** Minimal shape of the parts of FileSystemDirectoryHandle used here, so it can be tested without a browser. */
export interface DirectoryLike {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<DirectoryLike | FileHandleLike>;
}
export interface FileHandleLike {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
}

export async function scanDirectoryHandle(root: DirectoryLike): Promise<FolderScan> {
  const files: FolderFile[] = [];
  let omitted = 0;
  let visits = 0;
  let stoppedEarly = false;

  async function walk(dir: DirectoryLike, prefix: string, depth: number): Promise<void> {
    for await (const child of dir.values()) {
      if (stoppedEarly) return;
      visits += 1;
      if (visits > MAX_FOLDER_VISITS) {
        stoppedEarly = true;
        return;
      }
      if (child.kind === 'directory') {
        if (depth < MAX_FOLDER_DEPTH && !skipFolder(child.name)) await walk(child, `${prefix}${child.name}/`, depth + 1);
      } else if (isSupportedName(child.name)) {
        if (files.length >= MAX_FOLDER_RESULTS) {
          omitted += 1;
          continue;
        }
        try {
          const file = await child.getFile();
          if (file.size > MAX_FILE_SIZE_BYTES) omitted += 1;
          else files.push({ path: `${prefix}${child.name}`, file });
        } catch {
          omitted += 1;
        }
      }
    }
  }

  await walk(root, '', 0);
  return { files: files.sort(byPath), omitted, stoppedEarly };
}

/** Handles the files of an <input webkitdirectory>. Paths start with the chosen folder's name, which is dropped. */
export function scanFileList(list: ArrayLike<File>): FolderScan {
  const files: FolderFile[] = [];
  let omitted = 0;
  let stoppedEarly = false;
  const total = Math.min(list.length, MAX_FOLDER_VISITS);
  if (list.length > MAX_FOLDER_VISITS) stoppedEarly = true;
  for (let i = 0; i < total; i++) {
    const file = list[i];
    const full = file.webkitRelativePath !== '' ? file.webkitRelativePath : file.name;
    const parts = full.split('/');
    const inside = parts.length > 1 ? parts.slice(1) : parts;
    if (inside.length - 1 > MAX_FOLDER_DEPTH) continue;
    if (inside.slice(0, -1).some(skipFolder)) continue;
    if (!isSupportedName(file.name)) continue;
    if (file.size > MAX_FILE_SIZE_BYTES || files.length >= MAX_FOLDER_RESULTS) {
      omitted += 1;
      continue;
    }
    files.push({ path: inside.join('/'), file });
  }
  return { files: files.sort(byPath), omitted, stoppedEarly };
}

export type FolderSupport = 'directory-picker' | 'input-directory' | null;

/** Which way, if any, this browser lets the user choose a folder. Null hides the button. */
export function folderSupport(win: Window = window): FolderSupport {
  if (typeof (win as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function') return 'directory-picker';
  const input = win.document.createElement('input');
  if ('webkitdirectory' in input) return 'input-directory';
  return null;
}
