import { describe, expect, it } from 'vitest';
import { createRegistrar } from '../registerSW.ts';
import type { RegistrationEnvironment } from '../registerSW.ts';

type Handler = () => void;

class FakeTarget {
  handlers = new Map<string, Handler[]>();
  addEventListener(type: string, handler: Handler): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  emit(type: string): void {
    for (const handler of this.handlers.get(type) ?? []) handler();
  }
}

class FakeWorker extends FakeTarget {
  state = 'installing';
  messages: unknown[] = [];
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
}

class FakeRegistration extends FakeTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
}

class FakeContainer extends FakeTarget {
  controller: object | null = null;
  registration = new FakeRegistration();
  registered: string[] = [];
  register(url: string): Promise<FakeRegistration> {
    this.registered.push(url);
    return Promise.resolve(this.registration);
  }
}

function setup(options: { prod?: boolean; supported?: boolean; controlled?: boolean; baseUrl?: string } = {}) {
  const container = new FakeContainer();
  if (options.controlled ?? true) container.controller = {};
  const state = { reloads: 0 };
  const environment: RegistrationEnvironment = {
    prod: options.prod ?? true,
    baseUrl: options.baseUrl ?? '/',
    serviceWorker: options.supported === false ? undefined : (container as unknown as ServiceWorkerContainer),
    reload: () => {
      state.reloads += 1;
    },
  };
  const register = createRegistrar(() => environment);
  const offered: Array<() => void> = [];
  const start = async (): Promise<void> => {
    register((activate) => void offered.push(activate));
    await Promise.resolve();
    await Promise.resolve();
  };
  return { container, state, offered, start };
}

describe('registerServiceWorker', () => {
  it('does nothing outside a production build', async () => {
    const { container, start } = setup({ prod: false });
    await start();
    expect(container.registered).toEqual([]);
  });

  it('does nothing when service workers are unsupported', async () => {
    const { container, offered, start } = setup({ supported: false });
    await start();
    expect(container.registered).toEqual([]);
    expect(offered).toHaveLength(0);
  });

  it('registers sw.js under the base URL, once', async () => {
    const { container, start } = setup({ baseUrl: '/solfa/' });
    await start();
    await start();
    expect(container.registered).toEqual(['/solfa/sw.js']);
  });

  it('offers an update for a worker already waiting under an existing controller', async () => {
    const { container, offered, start } = setup();
    container.registration.waiting = new FakeWorker();
    await start();
    expect(offered).toHaveLength(1);
  });

  it('does not offer a waiting worker when nothing controls the page yet', async () => {
    const { container, offered, start } = setup({ controlled: false });
    container.registration.waiting = new FakeWorker();
    await start();
    expect(offered).toHaveLength(0);
  });

  it('offers an update when a new worker installs under an existing controller', async () => {
    const { container, offered, start } = setup();
    await start();
    const worker = new FakeWorker();
    container.registration.installing = worker;
    container.registration.emit('updatefound');
    worker.state = 'installing';
    worker.emit('statechange');
    expect(offered).toHaveLength(0);
    worker.state = 'installed';
    worker.emit('statechange');
    expect(offered).toHaveLength(1);
  });

  it('does not offer an update for the first install', async () => {
    const { container, offered, start } = setup({ controlled: false });
    await start();
    const worker = new FakeWorker();
    container.registration.installing = worker;
    container.registration.emit('updatefound');
    worker.state = 'installed';
    worker.emit('statechange');
    expect(offered).toHaveLength(0);
  });

  it('activating posts SKIP_WAITING and reloads exactly once on controllerchange', async () => {
    const { container, state, offered, start } = setup();
    const waiting = new FakeWorker();
    container.registration.waiting = waiting;
    await start();
    const activate = offered[0];
    expect(activate).toBeDefined();
    activate?.();
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(state.reloads).toBe(0);
    container.emit('controllerchange');
    container.emit('controllerchange');
    expect(state.reloads).toBe(1);
  });
});
