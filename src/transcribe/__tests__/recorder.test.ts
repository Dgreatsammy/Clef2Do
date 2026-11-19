import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecorderError, decodeRecording, describeMediaError, startRecorder, UNSUPPORTED_MESSAGE } from '../recorder.ts';
import type { RecorderEnvironment } from '../recorder.ts';

function domError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

interface Fake {
  env: RecorderEnvironment;
  getUserMedia: ReturnType<typeof vi.fn>;
  track: { stop: ReturnType<typeof vi.fn> };
  instances: FakeRecorder[];
}

class FakeRecorder {
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  emitData = true;
  start(): void {
    this.state = 'recording';
  }
  stop(): void {
    this.state = 'inactive';
    if (this.emitData) this.ondataavailable?.({ data: new Blob(['abc']) });
    this.onstop?.();
  }
}

function fake(overrides: { reject?: unknown; throwOnConstruct?: boolean; emitData?: boolean } = {}): Fake {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  const getUserMedia = vi.fn(() => (overrides.reject === undefined ? Promise.resolve(stream) : Promise.reject(overrides.reject)));
  const instances: FakeRecorder[] = [];
  class Ctor extends FakeRecorder {
    constructor() {
      super();
      if (overrides.throwOnConstruct) throw new Error('nope');
      this.emitData = overrides.emitData ?? true;
      instances.push(this);
    }
  }
  return {
    env: { mediaDevices: { getUserMedia } as unknown as MediaDevices, MediaRecorder: Ctor as unknown as typeof MediaRecorder },
    getUserMedia,
    track,
    instances,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('describeMediaError', () => {
  it.each([
    ['NotAllowedError', 'denied'],
    ['PermissionDeniedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'no-device'],
    ['OverconstrainedError', 'no-device'],
    ['NotSupportedError', 'unsupported'],
    ['TypeError', 'unsupported'],
    ['NotReadableError', 'busy'],
    ['AbortError', 'busy'],
    ['SomethingElse', 'error'],
  ])('%s becomes %s', (name, code) => {
    expect(describeMediaError(domError(name)).code).toBe(code);
  });
  it('copes with non-error values', () => {
    expect(describeMediaError(undefined).code).toBe('error');
    expect(describeMediaError('x').code).toBe('error');
    expect(describeMediaError({ name: 'NotAllowedError' }).code).toBe('denied');
  });
});

describe('startRecorder', () => {
  it('does not ask for the microphone until it is called', () => {
    const f = fake();
    expect(f.getUserMedia).not.toHaveBeenCalled();
  });

  it('reports an unsupported browser without calling anything', async () => {
    await expect(startRecorder({ mediaDevices: undefined, MediaRecorder: undefined })).rejects.toMatchObject({
      code: 'unsupported',
      message: UNSUPPORTED_MESSAGE,
    });
    const f = fake();
    await expect(startRecorder({ ...f.env, MediaRecorder: undefined })).rejects.toMatchObject({ code: 'unsupported' });
    expect(f.getUserMedia).not.toHaveBeenCalled();
  });

  it('turns permission denial, a missing device and a busy device into readable errors', async () => {
    for (const [name, code] of [['NotAllowedError', 'denied'], ['NotFoundError', 'no-device'], ['NotReadableError', 'busy']] as const) {
      const f = fake({ reject: domError(name) });
      const error = await startRecorder(f.env).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RecorderError);
      expect((error as RecorderError).code).toBe(code);
      expect((error as RecorderError).message.length).toBeGreaterThan(20);
    }
  });

  it('asks for audio only, with echo cancellation and noise suppression off', async () => {
    const f = fake();
    await startRecorder(f.env);
    expect(f.getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
  });

  it('records, stops, returns the data and releases the microphone', async () => {
    const f = fake();
    const active = await startRecorder(f.env);
    expect(f.instances[0]!.state).toBe('recording');
    const recording = await active.stop();
    expect(recording.blob.size).toBe(3);
    expect(f.track.stop).toHaveBeenCalled();
  });

  it('cancel releases the microphone', async () => {
    const f = fake();
    const active = await startRecorder(f.env);
    active.cancel();
    expect(f.track.stop).toHaveBeenCalled();
    expect(f.instances[0]!.state).toBe('inactive');
  });

  it('an empty recording is an error', async () => {
    const f = fake({ emitData: false });
    const active = await startRecorder(f.env);
    await expect(active.stop()).rejects.toMatchObject({ code: 'error' });
    expect(f.track.stop).toHaveBeenCalled();
  });

  it('an error before Stop is reported at once and a later stop() rejects with it', async () => {
    const f = fake();
    const onFailure = vi.fn();
    const active = await startRecorder(f.env, onFailure);
    f.instances[0]!.onerror?.();
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onFailure.mock.calls[0]![0]).toMatchObject({ code: 'error', message: 'The recording failed. Please try again.' });
    expect(f.track.stop).toHaveBeenCalled();
    f.instances[0]!.onstop?.();
    expect(onFailure).toHaveBeenCalledTimes(1);
    await expect(active.stop()).rejects.toMatchObject({ message: 'The recording failed. Please try again.' });
  });

  it('a recorder that stops by itself (device unplugged) is a failure, not an empty recording', async () => {
    const f = fake();
    const onFailure = vi.fn();
    const active = await startRecorder(f.env, onFailure);
    f.instances[0]!.stop();
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onFailure.mock.calls[0]![0].message).toContain('microphone stopped');
    await expect(active.stop()).rejects.toMatchObject({ code: 'error', message: expect.stringContaining('microphone stopped') });
  });

  it('a normal Stop does not call onFailure', async () => {
    const f = fake();
    const onFailure = vi.fn();
    const active = await startRecorder(f.env, onFailure);
    await active.stop();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('SecurityError is not reported as a blocked permission choice', () => {
    expect(describeMediaError(domError('SecurityError')).message).toContain('secure page');
    expect(describeMediaError(domError('NotAllowedError')).message).toContain('browser settings');
  });

  it('releases the microphone when MediaRecorder cannot be created', async () => {
    const f = fake({ throwOnConstruct: true });
    await expect(startRecorder(f.env)).rejects.toMatchObject({ code: 'unsupported' });
    expect(f.track.stop).toHaveBeenCalled();
  });
});

describe('decodeRecording', () => {
  function stubContext(decode: () => Promise<unknown>): void {
    class FakeContext {
      decodeAudioData = decode;
    }
    vi.stubGlobal('OfflineAudioContext', FakeContext);
  }

  it('averages channels into one', async () => {
    stubContext(() =>
      Promise.resolve({
        length: 3,
        sampleRate: 8000,
        numberOfChannels: 2,
        getChannelData: (c: number) => (c === 0 ? new Float32Array([1, 0, 0.5]) : new Float32Array([0, 1, 0.5])),
      }),
    );
    const decoded = await decodeRecording(new Blob(['x']));
    expect(decoded.sampleRate).toBe(8000);
    expect([...decoded.samples]).toEqual([0.5, 0.5, 0.5]);
  });

  it('reports a readable error when the data cannot be decoded', async () => {
    stubContext(() => Promise.reject(new Error('bad')));
    await expect(decodeRecording(new Blob(['x']))).rejects.toMatchObject({ code: 'error' });
  });
});
