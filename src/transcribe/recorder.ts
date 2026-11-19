// Microphone capture for the melody transcriber (D-065). Nothing here starts on its own: the caller
// invokes startRecorder from a click. Audio is kept in memory as a Blob and is never sent anywhere.
import { createAudioContext } from '../audio/context.ts';

export type RecorderErrorCode = 'unsupported' | 'denied' | 'no-device' | 'busy' | 'error';

export class RecorderError extends Error {
  readonly code: RecorderErrorCode;
  constructor(code: RecorderErrorCode, message: string) {
    super(message);
    this.name = 'RecorderError';
    this.code = code;
  }
}

export interface Recording {
  blob: Blob;
}

export interface ActiveRecorder {
  /** Stops capture, releases the microphone and resolves with the recording. */
  stop(): Promise<Recording>;
  /** Stops capture and releases the microphone without producing a recording. */
  cancel(): void;
}

/** Browser facilities the recorder needs; injectable for tests. */
export interface RecorderEnvironment {
  mediaDevices: Pick<MediaDevices, 'getUserMedia'> | undefined;
  MediaRecorder: typeof MediaRecorder | undefined;
}

function defaultEnvironment(): RecorderEnvironment {
  return {
    mediaDevices: typeof navigator === 'undefined' ? undefined : navigator.mediaDevices,
    MediaRecorder: typeof MediaRecorder === 'undefined' ? undefined : MediaRecorder,
  };
}

export const UNSUPPORTED_MESSAGE =
  'This browser cannot record from the microphone here. Recording needs a secure page (https or localhost) and a current browser. You can still import a MusicXML file.';

/** Maps a getUserMedia failure to a code and a message a singer can act on. */
export function describeMediaError(error: unknown): RecorderError {
  const name = error instanceof Error || (typeof error === 'object' && error !== null && 'name' in error)
    ? String((error as { name: unknown }).name)
    : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return new RecorderError(
        'denied',
        'Microphone access was blocked. Allow the microphone for this site in your browser settings, then press Start Recording again.',
      );
    case 'SecurityError':
      // Usually an insecure page or a Permissions-Policy block, not a choice the user made.
      return new RecorderError(
        'denied',
        'The browser does not allow microphone use on this page. Recording needs a secure page (https or localhost) that is not blocked from using the microphone.',
      );
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return new RecorderError('no-device', 'No microphone was found. Connect one and try again.');
    case 'NotSupportedError':
    case 'TypeError':
      return new RecorderError('unsupported', UNSUPPORTED_MESSAGE);
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return new RecorderError('busy', 'The microphone could not be started. Another app may be using it. Close it and try again.');
    default:
      return new RecorderError('error', 'Recording could not start. Please try again.');
  }
}

/**
 * Asks for the microphone (the browser shows its own permission prompt) and starts recording.
 * `onFailure` is called when the recorder fails or stops by itself before stop() is called (for
 * example the device is unplugged); the microphone is already released then, and a later stop()
 * rejects with the same error.
 */
export async function startRecorder(
  env: RecorderEnvironment = defaultEnvironment(),
  onFailure?: (error: RecorderError) => void,
): Promise<ActiveRecorder> {
  if (env.mediaDevices === undefined || typeof env.mediaDevices.getUserMedia !== 'function' || env.MediaRecorder === undefined) {
    throw new RecorderError('unsupported', UNSUPPORTED_MESSAGE);
  }
  let stream: MediaStream;
  try {
    // Echo cancellation and noise suppression are tuned for speech calls and distort sung pitch.
    stream = await env.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
  } catch (error: unknown) {
    throw describeMediaError(error);
  }
  const release = (): void => {
    for (const track of stream.getTracks()) track.stop();
  };
  let recorder: MediaRecorder;
  try {
    recorder = new env.MediaRecorder(stream);
  } catch {
    release();
    throw new RecorderError('unsupported', UNSUPPORTED_MESSAGE);
  }
  const chunks: Blob[] = [];
  let settled = false;
  let stopRequested = false;
  let failure: RecorderError | null = null;
  let finish: ((value: Recording) => void) | null = null;
  let fail: ((error: RecorderError) => void) | null = null;
  // A failure before stop() is kept so the UI hears about it now and a later stop() reports it.
  const failUnattended = (error: RecorderError): void => {
    release();
    if (settled) return;
    settled = true;
    failure = error;
    fail?.(error);
    if (!stopRequested) onFailure?.(error);
  };
  recorder.ondataavailable = (event: BlobEvent): void => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  recorder.onerror = (): void => {
    failUnattended(new RecorderError('error', 'The recording failed. Please try again.'));
  };
  recorder.onstop = (): void => {
    release();
    if (settled) return;
    if (!stopRequested) {
      failUnattended(new RecorderError('error', 'The microphone stopped recording. Check that it is still connected, then press Start Recording again.'));
      return;
    }
    settled = true;
    if (chunks.length === 0) fail?.(new RecorderError('error', 'Nothing was recorded. Please try again.'));
    else finish?.({ blob: new Blob(chunks, { type: recorder.mimeType }) });
  };
  try {
    recorder.start();
  } catch {
    release();
    throw new RecorderError('error', 'Recording could not start. Please try again.');
  }
  return {
    stop(): Promise<Recording> {
      return new Promise<Recording>((resolve, reject) => {
        if (failure !== null) {
          reject(failure);
          return;
        }
        stopRequested = true;
        finish = resolve;
        fail = reject;
        if (recorder.state === 'inactive') {
          release();
          reject(new RecorderError('error', 'Nothing was recorded. Please try again.'));
          return;
        }
        try {
          recorder.stop();
        } catch {
          release();
          reject(new RecorderError('error', 'The recording could not be stopped cleanly. Please try again.'));
        }
      });
    },
    cancel(): void {
      settled = true;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Already stopped.
      }
      release();
    },
  };
}

export interface DecodedAudio {
  samples: Float32Array;
  sampleRate: number;
}

/** Decodes a recording to one channel (channels averaged). Throws a RecorderError the UI can show. */
export async function decodeRecording(blob: Blob): Promise<DecodedAudio> {
  let context: BaseAudioContext;
  let closer: (() => void) | null = null;
  try {
    if (typeof OfflineAudioContext === 'function') {
      context = new OfflineAudioContext(1, 1, 44100);
    } else {
      const live = createAudioContext();
      context = live;
      closer = (): void => void live.close().catch(() => undefined);
    }
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const length = buffer.length;
    const mono = new Float32Array(length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < length; i++) mono[i] = mono[i]! + data[i]! / buffer.numberOfChannels;
    }
    return { samples: mono, sampleRate: buffer.sampleRate };
  } catch {
    throw new RecorderError('error', 'The recording could not be read. Please record again.');
  } finally {
    closer?.();
  }
}
