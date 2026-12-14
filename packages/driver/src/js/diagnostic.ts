export type DriverDiagnostic = {
  level?: "info" | "error";
  phase: "driver" | "worker" | "canvas" | "webgl" | "frame";
  event: string;
  data?: Record<string, unknown>;
};

export function emitDiagnostic(
  callback: ((diagnostic: DriverDiagnostic) => unknown) | undefined,
  diagnostic: DriverDiagnostic,
): void {
  if (!callback) return;
  try {
    Promise.resolve(callback(diagnostic)).catch(() => {});
  } catch {
    // Diagnostic telemetry is best-effort and must never fail the worker.
  }
}
