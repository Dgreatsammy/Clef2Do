// Share a score file, or download it when sharing files is not supported (D-039 item 1).
// Browser objects are injected so the fallback logic is testable. Nothing here uses the network.

export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled';

export interface ShareNavigatorLike {
  share?: (data: { files: File[]; title?: string }) => Promise<void>;
  canShare?: (data: { files: File[] }) => boolean;
}

export interface AnchorLike {
  href: string;
  download: string;
  click(): void;
  remove(): void;
}

export interface ShareDeps {
  navigator: ShareNavigatorLike;
  createAnchor: () => AnchorLike;
  appendAnchor: (anchor: AnchorLike) => void;
  createObjectUrl: (file: File) => string;
  revokeObjectUrl: (url: string) => void;
  /** Runs `task` shortly after the click; some browsers need the URL to outlive it. */
  later: (task: () => void) => void;
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function download(file: File, deps: ShareDeps): void {
  const url = deps.createObjectUrl(file);
  const anchor = deps.createAnchor();
  anchor.href = url;
  anchor.download = file.name;
  deps.appendAnchor(anchor);
  anchor.click();
  deps.later(() => {
    anchor.remove();
    deps.revokeObjectUrl(url);
  });
}

export async function shareOrDownload(file: File, deps: ShareDeps): Promise<ShareOutcome> {
  const { share, canShare } = deps.navigator;
  if (share !== undefined && canShare !== undefined) {
    let supported: boolean;
    try {
      supported = canShare.call(deps.navigator, { files: [file] });
    } catch {
      supported = false;
    }
    if (supported) {
      try {
        await share.call(deps.navigator, { files: [file], title: file.name });
        return 'shared';
      } catch (error) {
        if (isAbort(error)) return 'cancelled';
        // Any other failure: fall back to a download so the user still gets the file.
      }
    }
  }
  download(file, deps);
  return 'downloaded';
}

/** The real browser dependencies. */
export function browserShareDeps(): ShareDeps {
  return {
    navigator,
    createAnchor: () => document.createElement('a'),
    appendAnchor: (anchor) => {
      if (anchor instanceof Node) document.body.appendChild(anchor);
    },
    createObjectUrl: (file) => URL.createObjectURL(file),
    revokeObjectUrl: (url) => URL.revokeObjectURL(url),
    later: (task) => void setTimeout(task, 1000),
  };
}
