import { assertEquals, assertFalse } from "@std/assert";
import * as Comlink from "comlink";
import { type DriverDiagnostic, emitDiagnostic } from "../../src/js/diagnostic.ts";

class UncloneableWorkerHost {
  onDiagnostic: ((diagnostic: DriverDiagnostic) => void) | undefined;

  uncloneableMethod() {
    return () => {};
  }

  diagnostic(diagnostic: DriverDiagnostic) {
    emitDiagnostic(this.onDiagnostic, diagnostic);
  }
}

Deno.test("emitDiagnostic invokes Comlink proxy callbacks without cloning worker `this`", async () => {
  const received: DriverDiagnostic[] = [];
  const unhandled: unknown[] = [];
  const onUnhandled = (event: PromiseRejectionEvent) => unhandled.push(event.reason);
  globalThis.addEventListener("unhandledrejection", onUnhandled);

  const { port1, port2 } = new MessageChannel();
  let delivered!: () => void;
  const done = new Promise<void>((resolve) => {
    delivered = resolve;
  });

  try {
    const workerSide = new UncloneableWorkerHost();
    Comlink.expose(
      {
        attach(cb: (diagnostic: DriverDiagnostic) => void) {
          workerSide.onDiagnostic = cb;
          // Simulate downlevel optional-call lowering Check: emitDiagnostic receives a plain fn value,
          // never invoking `this.onDiagnostic.call(this, ...)` on the Comlink Proxy.
          workerSide.diagnostic({ phase: "worker", event: "start", data: { ok: true }, level: "info" });
        },
      },
      port1,
    );

    const mainSide = Comlink.wrap<{ attach(cb: (diagnostic: DriverDiagnostic) => void): Promise<void> }>(port2);
    await mainSide.attach(
      Comlink.proxy((diagnostic: DriverDiagnostic) => {
        received.push(diagnostic);
        delivered();
      }),
    );

    await done;
    await new Promise((resolve) => setTimeout(resolve, 10));

    assertEquals(received, [{ phase: "worker", event: "start", data: { ok: true }, level: "info" }]);
    assertEquals(unhandled, []);
  } finally {
    globalThis.removeEventListener("unhandledrejection", onUnhandled);
    port1.close();
    port2.close();
  }
});

Deno.test("emitDiagnostic swallows rejected async callbacks without unhandled rejections", async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (event: PromiseRejectionEvent) => unhandled.push(event.reason);
  globalThis.addEventListener("unhandledrejection", onUnhandled);

  try {
    let called = false;
    emitDiagnostic(
      () => {
        called = true;
        return Promise.reject(new DOMException("DataCloneError", "DataCloneError"));
      },
      { phase: "frame", event: "complete" },
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    assertFalse(!called);
    assertEquals(unhandled, []);
  } finally {
    globalThis.removeEventListener("unhandledrejection", onUnhandled);
  }
});
