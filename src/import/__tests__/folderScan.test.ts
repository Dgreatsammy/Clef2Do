// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  MAX_FOLDER_DEPTH,
  MAX_FOLDER_RESULTS,
  MAX_FOLDER_VISITS,
  folderSupport,
  isSupportedName,
  scanDirectoryHandle,
  scanFileList,
} from '../folderScan.ts';
import type { DirectoryLike, FileHandleLike } from '../folderScan.ts';
import { MAX_FILE_SIZE_BYTES } from '../readFile.ts';

function fileHandle(name: string, size = 3): FileHandleLike {
  return { kind: 'file', name, getFile: () => Promise.resolve(new File([new Uint8Array(size)], name)) };
}
function dir(name: string, children: (DirectoryLike | FileHandleLike)[]): DirectoryLike {
  return {
    kind: 'directory',
    name,
    async *values() {
      for (const c of children) yield c;
    },
  };
}
function listed(name: string, relative: string, size = 3): File {
  const file = new File([new Uint8Array(size)], name);
  Object.defineProperty(file, 'webkitRelativePath', { value: relative });
  return file;
}

describe('isSupportedName', () => {
  it('accepts .mxl, .musicxml and .xml in any case, and nothing else', () => {
    for (const n of ['a.mxl', 'A.MusicXML', 'b.XML']) expect(isSupportedName(n)).toBe(true);
    for (const n of ['a.pdf', 'a.mid', 'a.xml.txt', 'mxl']) expect(isSupportedName(n)).toBe(false);
  });
});

describe('scanDirectoryHandle', () => {
  it('finds supported files recursively, sorted, with folder paths', async () => {
    const root = dir('Music', [
      fileHandle('b.mxl'),
      fileHandle('notes.pdf'),
      dir('Hymns', [fileHandle('a.musicxml'), dir('Deep', [fileHandle('c.xml')])]),
    ]);
    const scan = await scanDirectoryHandle(root);
    expect(scan.files.map((f) => f.path)).toEqual(['b.mxl', 'Hymns/a.musicxml', 'Hymns/Deep/c.xml']);
    expect(scan.omitted).toBe(0);
    expect(scan.stoppedEarly).toBe(false);
  });

  it('skips hidden folders, node_modules and folders deeper than the limit', async () => {
    let deep: DirectoryLike = dir('d', [fileHandle('too-deep.mxl')]);
    for (let i = 0; i < MAX_FOLDER_DEPTH; i++) deep = dir(`d${i}`, [deep]);
    const root = dir('r', [dir('.hidden', [fileHandle('h.mxl')]), dir('node_modules', [fileHandle('n.mxl')]), deep, fileHandle('ok.mxl')]);
    const scan = await scanDirectoryHandle(root);
    expect(scan.files.map((f) => f.path)).toEqual(['ok.mxl']);
  });

  it('caps the number listed and counts the rest', async () => {
    const root = dir('r', Array.from({ length: MAX_FOLDER_RESULTS + 5 }, (_, i) => fileHandle(`f${i}.mxl`)));
    const scan = await scanDirectoryHandle(root);
    expect(scan.files).toHaveLength(MAX_FOLDER_RESULTS);
    expect(scan.omitted).toBe(5);
  });

  it('leaves out files over the import size limit', async () => {
    const root = dir('r', [fileHandle('big.mxl', MAX_FILE_SIZE_BYTES + 1), fileHandle('small.mxl')]);
    const scan = await scanDirectoryHandle(root);
    expect(scan.files.map((f) => f.path)).toEqual(['small.mxl']);
    expect(scan.omitted).toBe(1);
  });

  it('stops early in a folder with too many entries', async () => {
    const root = dir('r', Array.from({ length: MAX_FOLDER_VISITS + 10 }, (_, i) => fileHandle(`p${i}.jpg`)));
    const scan = await scanDirectoryHandle(root);
    expect(scan.stoppedEarly).toBe(true);
    expect(scan.files).toHaveLength(0);
  });
});

describe('scanFileList', () => {
  it('filters by extension, drops the chosen folder name and sorts', () => {
    const scan = scanFileList([
      listed('z.mxl', 'Music/z.mxl'),
      listed('a.xml', 'Music/Sub/a.xml'),
      listed('pic.png', 'Music/pic.png'),
      listed('h.mxl', 'Music/.git/h.mxl'),
    ]);
    expect(scan.files.map((f) => f.path)).toEqual(['Sub/a.xml', 'z.mxl']);
  });

  it('applies the result, size and visit caps', () => {
    const many = Array.from({ length: MAX_FOLDER_RESULTS + 2 }, (_, i) => listed(`f${i}.mxl`, `M/f${i}.mxl`));
    const scan = scanFileList([...many, listed('big.mxl', 'M/big.mxl', MAX_FILE_SIZE_BYTES + 1)]);
    expect(scan.files).toHaveLength(MAX_FOLDER_RESULTS);
    expect(scan.omitted).toBe(3);
    const huge = Array.from({ length: MAX_FOLDER_VISITS + 1 }, (_, i) => listed(`p${i}.jpg`, `M/p${i}.jpg`));
    expect(scanFileList(huge).stoppedEarly).toBe(true);
  });
});

describe('folderSupport', () => {
  it('prefers the directory picker, then webkitdirectory, else null', () => {
    const withPicker = { showDirectoryPicker: () => {}, document } as unknown as Window;
    expect(folderSupport(withPicker)).toBe('directory-picker');
    expect(folderSupport({ document } as unknown as Window)).toBe(
      'webkitdirectory' in document.createElement('input') ? 'input-directory' : null,
    );
    const bare = { document: { createElement: () => ({}) } } as unknown as Window;
    expect(folderSupport(bare)).toBeNull();
  });
});
