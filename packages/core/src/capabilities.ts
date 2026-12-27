export interface Capabilities {
  opfs: boolean; indexedDb: boolean; fileSystemAccess: boolean;
  mediaRecorder: boolean; audioWorklet: boolean; webCodecsAudio: boolean;
  shareFiles: boolean; wakeLock: boolean; barcodeDetector: boolean;
  tier: "full" | "standard" | "limited";
}
export async function detectCapabilities(probe: () => Promise<{ opfs: boolean; indexedDb: boolean }>): Promise<Capabilities> {
  const storage = await probe().catch(() => ({ opfs: false, indexedDb: false }));
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency ?? 4;
  const tier = mem !== undefined && mem <= 2 || cores <= 2 ? "limited" : mem !== undefined && mem >= 8 && cores >= 8 ? "full" : "standard";
  let shareFiles = false;
  try {
    shareFiles = typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [new File(["x"], "x.txt", { type: "text/plain" })] });
  } catch { shareFiles = false; }
  return {
    opfs: storage.opfs, indexedDb: storage.indexedDb,
    fileSystemAccess: "showOpenFilePicker" in window,
    mediaRecorder: typeof MediaRecorder !== "undefined",
    audioWorklet: typeof AudioWorkletNode !== "undefined",
    webCodecsAudio: typeof AudioEncoder !== "undefined",
    shareFiles,
    wakeLock: "wakeLock" in navigator,
    barcodeDetector: "BarcodeDetector" in window,
    tier,
  };
}
