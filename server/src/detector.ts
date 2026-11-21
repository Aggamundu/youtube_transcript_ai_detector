import { DurableObject } from 'cloudflare:workers';

/**
 * Runs the trained classifier (ai-text-detector scripts/serve.py, CPU) in a Cloudflare Container.
 * Each Durable Object owns one container; the Worker picks one with `detectorStub`.
 * The container is started on the first request and stops after IDLE_MS without requests.
 */

/**
 * Container size: 2 vCPU, 8 GiB. PyTorch plus the model needs about 2 GB. Measured on CPU: ~0.8 s per
 * 350-word section with 2 threads vs ~1.4 s with 1 (a 20-minute video: ~7 s vs ~11 s).
 */
const INSTANCE = 'standard-3';
/** PyTorch threads; match the instance's vCPUs so threads don't fight over the cores. */
const THREADS = '2';
const PORT = 8000;
/** Stop the container after 15 minutes without requests (memory is billed while it runs). */
const IDLE_MS = 15 * 60 * 1000;
/** Loading PyTorch and the 571 MB model on a cold start; give up after this long. */
const STARTUP_MS = 90_000;
/** Containers sharing the load. More means fewer queued requests but more cold starts and memory. */
const POOL_SIZE = 1;

/** Picks a container for one request. */
export function detectorStub(ns: DurableObjectNamespace): Fetcher {
  return ns.getByName(`detector-${Math.floor(Math.random() * POOL_SIZE)}`);
}

export class DetectorContainer extends DurableObject {
  private starting: Promise<void> | null = null;

  /** Starts the container if needed and waits until serve.py answers /health (the model is loaded by then). */
  private ensureRunning(): Promise<void> {
    const container = this.ctx.container!;
    if (container.running && !this.starting) return Promise.resolve();
    this.starting ??= (async () => {
      if (!container.running) {
        container.start({ image: container.images.base, instance: INSTANCE, env: { OMP_NUM_THREADS: THREADS } });
        container.monitor().catch((error) => console.error('[detector] container exited:', error));
      }
      await container.setInactivityTimeout(IDLE_MS);
      const port = container.getTcpPort(PORT);
      const deadline = Date.now() + STARTUP_MS;
      while (Date.now() < deadline) {
        try {
          if ((await port.fetch('http://container/health')).ok) return;
        } catch {
          // not listening yet
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      throw new Error(`detector container not ready after ${STARTUP_MS / 1000}s`);
    })().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  /** Forwards the request to serve.py inside the container. */
  override async fetch(request: Request): Promise<Response> {
    try {
      await this.ensureRunning();
    } catch (error) {
      console.error('[detector]', error);
      return new Response(JSON.stringify({ error: String(error) }), { status: 503 });
    }
    return this.ctx.container!.getTcpPort(PORT).fetch(request);
  }
}
