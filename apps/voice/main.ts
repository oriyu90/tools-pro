import {
  createAsset, updateAsset, listAssets, getAsset, readBlob, appendBlob,
  trashAsset, duplicateAsset, saveProject, getProject, listProjects, newProject,
  recordActivity, detectCapabilities, probeStorage, shareOrDownload, downloadBlob, pickFiles,
  safeFilename, storageEstimate, type Asset, type Project,
} from "@tp/core";
import {
  el, icon, esc, toast, confirmDialog, attachContextMenu,
  formatBytes, formatDuration, formatDateTime,
} from "@tp/ui";
import { initShell } from "../shared";
import {
  computePeaks, renderPcm, encodeWav, encodeAiff, cueSheet, floatToInt16, interleave,
  type Marker, type PcmInfo,
} from "./audio-utils";
import { workletSource } from "./pcm-worklet";
import { FORMAT_INFO, type ExportFormat } from "./exporter";

initShell({ current: "voice" });
void recordActivity("voice");

type Preset = "meeting" | "memo" | "music";
const PRESETS: Record<Preset, { note: string; channels: number; constraints: MediaTrackConstraints }> = {
  meeting: {
    note: "会議向け：モノラル、ノイズ抑制・反響除去・音量自動調整ON。長時間でも容量を抑えます。",
    channels: 1,
    constraints: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  },
  memo: {
    note: "ボイスメモ向け：モノラル、ノイズ抑制ON。声を聞き取りやすく録ります。",
    channels: 1,
    constraints: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  },
  music: {
    note: "音楽・原音向け：ステレオ、抑制・自動調整OFF。楽器や環境音をそのまま録ります（容量は大きめ）。",
    channels: 2,
    constraints: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
  },
};

interface EditState {
  trimStart: number; trimEnd: number; markers: Marker[];
  fadeIn: number; fadeOut: number; gainDb: number; normalize: boolean;
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const els = {
  list: $("rec-list"), listEmpty: $("list-empty"), presetSeg: $("preset-seg"),
  presetNote: $("preset-note"), mic: $<HTMLSelectElement>("mic-select"),
  title: $<HTMLInputElement>("title-input"), timeChip: $("time-chip"),
  wave: $<HTMLCanvasElement>("wave"), waveWrap: $("wave-wrap"), waveEmpty: $("wave-empty"),
  levelBar: $("level-bar"), levelDb: $("level-db"),
  record: $<HTMLButtonElement>("record-btn"), pause: $<HTMLButtonElement>("pause-btn"),
  play: $<HTMLButtonElement>("play-btn"), toStart: $<HTMLButtonElement>("to-start"),
  markerBtn: $<HTMLButtonElement>("marker-btn"), markerAdd2: $<HTMLButtonElement>("marker-add2"),
  trimStart: $<HTMLInputElement>("trim-start"), trimEnd: $<HTMLInputElement>("trim-end"),
  trimStartLabel: $("trim-start-label"), trimEndLabel: $("trim-end-label"),
  speed: $<HTMLSelectElement>("speed-select"), loop: $<HTMLInputElement>("loop-check"),
  markerList: $("marker-list"), markerEmpty: $("marker-empty"),
  detail: $("detail-list"), fadeIn: $<HTMLInputElement>("fade-in"),
  fadeOut: $<HTMLInputElement>("fade-out"), gain: $<HTMLInputElement>("gain"),
  normalize: $<HTMLInputElement>("normalize-check"),
  duplicate: $<HTMLButtonElement>("duplicate-btn"), favorite: $<HTMLButtonElement>("favorite-btn"),
  del: $<HTMLButtonElement>("delete-btn"), exportOpen: $<HTMLButtonElement>("export-open"),
  saveState: $("save-state"), capState: $("cap-state"), transportNote: $("transport-note"),
};
els.pause.innerHTML = icon("pause"); els.play.innerHTML = icon("play");
els.toStart.innerHTML = icon("back"); els.markerBtn.innerHTML = icon("flag");

let preset: Preset = "meeting";
let assets: Asset[] = [];
let current: Asset | null = null;
let project: Project | null = null;
let pcm: Int16Array | null = null;
let info: PcmInfo = { sampleRate: 48000, channels: 1, frames: 0 };
let peaks: Float32Array | null = null;
let edit: EditState = freshEdit();
let playhead = 0; // seconds within full recording

function freshEdit(): EditState {
  return { trimStart: 0, trimEnd: 0, markers: [], fadeIn: 0, fadeOut: 0, gainDb: 0, normalize: false };
}
function duration(): number { return info.frames / info.sampleRate; }
function setSaveState(s: string): void { els.saveState.textContent = s; }
function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

// ---------- list ----------
async function refreshList(selectId?: string): Promise<void> {
  assets = (await listAssets({ kind: "audio" })).filter((a) => a.meta.pcm === true || a.appId === "voice");
  els.list.replaceChildren();
  els.listEmpty.hidden = assets.length > 0;
  for (const a of assets) {
    const b = el("button", "rec-item");
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(current?.id === a.id));
    const dur = typeof a.meta.durationSec === "number" ? formatDuration(a.meta.durationSec) : "";
    b.innerHTML = `<span class="name">${a.favorite ? "★ " : ""}${esc(a.name)}</span>
      <span class="meta">${formatDateTime(a.createdAt)}${dur ? ` ・ ${dur}` : ""} ・ ${formatBytes(a.size)}</span>`;
    b.title = "右クリック / 長押しでダウンロードなどのメニュー";
    b.addEventListener("click", () => void openAsset(a.id));
    attachContextMenu(b, () => [
      { label: "ダウンロード（WAV）", run: () => void downloadAsset(a, "wav") },
      { label: "MP3でダウンロード", run: () => void downloadAsset(a, "mp3") },
      { label: "FLACでダウンロード", run: () => void downloadAsset(a, "flac") },
      { label: "開く", run: () => void openAsset(a.id) },
      {
        label: a.favorite ? "★ お気に入り解除" : "お気に入り",
        run: () => void (async () => {
          a.favorite = !a.favorite;
          await updateAsset(a);
          if (current?.id === a.id) syncEditUi();
          await refreshList();
        })(),
      },
      {
        label: "複製",
        run: () => void (async () => {
          const copy = await duplicateAsset(a.id);
          toast("複製しました");
          await refreshList(copy.id);
        })(),
      },
      {
        label: "ゴミ箱へ移動", danger: true,
        run: () => void (async () => {
          const ok = await confirmDialog({
            title: "ゴミ箱へ移動しますか？",
            body: `「${a.name}」をゴミ箱へ移動します。メディアフォルダから復元できます。`,
            okLabel: "ゴミ箱へ", danger: true,
          });
          if (!ok) return;
          await trashAsset(a.id);
          if (current?.id === a.id) {
            current = null; project = null; pcm = null; peaks = null;
            info = { sampleRate: 48000, channels: 1, frames: 0 };
            edit = freshEdit(); playhead = 0;
            els.title.value = "新しい録音";
            syncEditUi();
          }
          await refreshList();
        })(),
      },
    ]);
    els.list.append(b);
  }
  if (selectId) await openAsset(selectId);
}
async function openAsset(id: string): Promise<void> {
  if (recording) { toast("録音中は切り替えできません"); return; }
  stopPlayback();
  const asset = await getAsset(id);
  if (!asset) { toast("録音が見つかりません"); return; }
  current = asset;
  if (asset.meta.pcm !== true) {
    // Device/media audio that is not a PCM master yet: decode and convert in place.
    const raw = await readBlob(asset);
    const ctx = new OfflineAudioContext(2, 1, 48000);
    const decoded = await ctx.decodeAudioData(raw);
    const channels = Math.min(2, decoded.numberOfChannels);
    const chans: Float32Array[] = [];
    for (let c = 0; c < channels; c++) chans.push(decoded.getChannelData(c));
    const int16 = floatToInt16(interleave(chans));
    const { writeBlob } = await import("@tp/core");
    asset.blobPath = await writeBlob(asset.id, int16.buffer.slice(0) as ArrayBuffer);
    asset.mime = "audio/x-pcm";
    asset.size = int16.byteLength;
    asset.meta = { ...asset.meta, pcm: true, sampleRate: decoded.sampleRate, channels, durationSec: decoded.duration };
    await updateAsset(asset);
  }
  const buf = await readBlob(asset);
  pcm = new Int16Array(buf);
  info = {
    sampleRate: Number(asset.meta.sampleRate ?? 48000),
    channels: Number(asset.meta.channels ?? 1),
    frames: Math.floor(pcm.length / Number(asset.meta.channels ?? 1)),
  };
  peaks = computePeaks(pcm, info.channels, info.sampleRate);
  const projects = await listProjects("voice");
  project = projects.find((p) => p.assetId === asset.id) ?? null;
  if (!project) {
    project = newProject("voice", asset.name, asset.id);
    project.data = { ...freshEdit(), trimEnd: duration() };
    await saveProject(project);
  }
  edit = { ...freshEdit(), ...(project.data as Partial<EditState>) };
  if (!edit.trimEnd || edit.trimEnd > duration()) edit.trimEnd = duration();
  playhead = edit.trimStart;
  els.title.value = asset.name;
  syncEditUi();
  await refreshList();
  setSaveState("保存済み（tools-proストレージ）");
}
/**
 * Quick download from the recording list (right-click / long-press menu).
 * The recording already lives in tools-pro storage; this renders it with its
 * saved edit state (trim/markers/fades) when one exists.
 */
async function downloadAsset(asset: Asset, format: "wav" | "mp3" | "flac"): Promise<void> {
  try {
    toast(`${asset.name} を${format.toUpperCase()}で準備中…`);
    if (asset.meta.pcm !== true) {
      const raw = await readBlob(asset);
      downloadBlob(new Blob([raw], { type: asset.mime }), safeFilename(asset.name));
      return;
    }
    const buf = await readBlob(asset);
    const assetPcm = new Int16Array(buf);
    const channels = Number(asset.meta.channels ?? 1);
    const assetInfo: PcmInfo = {
      sampleRate: Number(asset.meta.sampleRate ?? 48000),
      channels,
      frames: Math.floor(assetPcm.length / channels),
    };
    const assetDur = assetInfo.frames / assetInfo.sampleRate;
    const projects = await listProjects("voice");
    const assetProject = projects.find((p) => p.assetId === asset.id);
    const assetEdit: EditState = { ...freshEdit(), trimEnd: assetDur,
      ...((assetProject?.data ?? {}) as Partial<EditState>) };
    if (!assetEdit.trimEnd || assetEdit.trimEnd > assetDur) assetEdit.trimEnd = assetDur;
    const rendered = renderPcm(assetPcm, assetInfo,
      { startSec: assetEdit.trimStart, endSec: assetEdit.trimEnd },
      { fadeInSec: assetEdit.fadeIn, fadeOutSec: assetEdit.fadeOut,
        gainDb: assetEdit.gainDb, normalize: assetEdit.normalize });
    const renderedInfo: PcmInfo = { ...assetInfo,
      frames: Math.floor(rendered.length / channels) };
    const markers = assetEdit.markers
      .filter((m) => m.atSec >= assetEdit.trimStart && m.atSec <= assetEdit.trimEnd)
      .map((m) => ({ ...m, atSec: m.atSec - assetEdit.trimStart }));
    const filename = `${safeFilename(asset.name)}.${format}`;
    let blob: Blob;
    if (format === "wav") {
      blob = encodeWav(rendered, renderedInfo, { bits: 16, markers, title: asset.name });
    } else {
      const { encodeWithMediabunny } = await import("./exporter");
      blob = await encodeWithMediabunny(format, rendered, renderedInfo,
        { bitrateKbps: 192, title: asset.name });
    }
    await shareOrDownload(blob, filename);
    toast(`${filename} を保存しました（${formatBytes(blob.size)}）`);
  } catch (e) {
    toast(e instanceof Error ? e.message : "ダウンロードに失敗しました");
  }
}
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persistEdit(): void {
  if (!project || !current) return;
  project.data = { ...edit };
  project.name = current.name;
  setSaveState("保存中…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void saveProject(project!).then(() => setSaveState("保存済み（tools-proストレージ）"));
  }, 600);
}
function syncEditUi(): void {
  const dur = duration();
  const has = !!current && dur > 0;
  for (const b of [els.play, els.toStart, els.markerBtn, els.markerAdd2, els.exportOpen,
    els.duplicate, els.favorite, els.del]) b.disabled = !has || recording;
  els.trimStart.disabled = els.trimEnd.disabled = !has;
  els.trimStart.max = els.trimEnd.max = String(Math.max(0, dur));
  els.trimStart.value = String(edit.trimStart);
  els.trimEnd.value = String(edit.trimEnd);
  els.trimStartLabel.textContent = fmtTime(edit.trimStart);
  els.trimEndLabel.textContent = fmtTime(edit.trimEnd);
  els.fadeIn.value = String(edit.fadeIn);
  els.fadeOut.value = String(edit.fadeOut);
  els.gain.value = String(edit.gainDb);
  els.normalize.checked = edit.normalize;
  els.favorite.textContent = current?.favorite ? "★ お気に入り" : "お気に入り";
  els.waveEmpty.hidden = has || recording;
  renderMarkers();
  renderDetail();
  drawWave();
  updateTimeChip();
}
function renderDetail(): void {
  if (!current) {
    els.detail.innerHTML = "<dt>状態</dt><dd>未選択</dd>";
    return;
  }
  const rows: [string, string][] = [
    ["長さ", formatDuration(duration())],
    ["トリム後", formatDuration(Math.max(0, edit.trimEnd - edit.trimStart))],
    ["サンプルレート", `${info.sampleRate} Hz`],
    ["チャンネル", info.channels === 2 ? "ステレオ" : "モノラル"],
    ["マスター容量", formatBytes(current.size)],
    ["保存先", "tools-proストレージ"],
    ["作成", formatDateTime(current.createdAt)],
  ];
  els.detail.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
}
function renderMarkers(): void {
  els.markerList.replaceChildren();
  els.markerEmpty.hidden = edit.markers.length > 0;
  const sorted = [...edit.markers].sort((a, b) => a.atSec - b.atSec);
  for (const m of sorted) {
    const li = el("li", "marker-item");
    const at = el("button", "at", fmtTime(m.atSec));
    at.addEventListener("click", () => { playhead = m.atSec; drawWave(); updateTimeChip(); });
    const input = el("input") as HTMLInputElement;
    input.value = m.label; input.placeholder = "マーカー名"; input.maxLength = 60;
    input.setAttribute("aria-label", "マーカー名");
    input.addEventListener("change", () => { m.label = input.value; persistEdit(); });
    const del = el("button", "icon-btn");
    del.innerHTML = icon("trash", 18);
    del.setAttribute("aria-label", "マーカーを削除");
    del.addEventListener("click", () => {
      edit.markers = edit.markers.filter((x) => x.id !== m.id);
      persistEdit(); syncEditUi();
    });
    li.append(at, input, del);
    els.markerList.append(li);
  }
}
function addMarker(): void {
  if (!current) return;
  const at = Math.min(Math.max(playhead, 0), duration());
  edit.markers.push({ id: `${Date.now()}`, atSec: at, label: `マーカー ${edit.markers.length + 1}` });
  persistEdit(); syncEditUi();
  toast(`${fmtTime(at)} にマーカーを追加しました`);
}
els.markerBtn.addEventListener("click", addMarker);
els.markerAdd2.addEventListener("click", addMarker);

// ---------- waveform ----------
function drawWave(): void {
  const canvas = els.wave;
  const rect = els.waveWrap.getBoundingClientRect();
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext("2d")!;
  const styles = getComputedStyle(document.documentElement);
  const fg = styles.getPropertyValue("--text").trim() || "#f5f5f5";
  const faint = styles.getPropertyValue("--text-faint").trim() || "#737373";
  ctx.clearRect(0, 0, w, h);
  const dur = duration();
  const data = recording ? livePeaks : peaks;
  if (!data || data.length === 0 || (dur <= 0 && !recording)) return;
  const buckets = data.length / 2;
  const viewDur = recording ? Math.max(10, buckets / 100) : dur;
  const x = (sec: number) => (sec / viewDur) * w;
  // trim shading
  if (!recording && dur > 0) {
    ctx.fillStyle = "rgba(127,127,127,0.18)";
    ctx.fillRect(0, 0, x(edit.trimStart), h);
    ctx.fillRect(x(edit.trimEnd), 0, w - x(edit.trimEnd), h);
  }
  const barW = Math.max(1, w / buckets);
  for (let i = 0; i < buckets; i++) {
    const min = data[i * 2]!, max = data[i * 2 + 1]!;
    const sec = (i / buckets) * viewDur;
    const inTrim = recording || (sec >= edit.trimStart && sec <= edit.trimEnd);
    ctx.fillStyle = inTrim ? fg : faint;
    const y1 = (1 - (max + 1) / 2) * h;
    const y2 = (1 - (min + 1) / 2) * h;
    ctx.fillRect(i * barW, y1, Math.max(1, barW * 0.72), Math.max(1.5 * dpr, y2 - y1));
  }
  // markers
  if (!recording) {
    ctx.fillStyle = styles.getPropertyValue("--marker").trim() || "#facc15";
    for (const m of edit.markers) ctx.fillRect(x(m.atSec) - dpr, 0, 2 * dpr, 14 * dpr);
  }
  // playhead / trim handles
  ctx.fillStyle = styles.getPropertyValue("--record").trim() || "#ef4444";
  ctx.fillRect(x(recording ? viewDur : playhead) - dpr, 0, 2 * dpr, h);
  if (!recording && dur > 0) {
    ctx.fillStyle = fg;
    for (const sec of [edit.trimStart, edit.trimEnd]) {
      ctx.fillRect(x(sec) - 2 * dpr, 0, 4 * dpr, h);
    }
  }
}
new ResizeObserver(() => drawWave()).observe(els.waveWrap);
addEventListener("tp-themechange", () => drawWave());
let dragMode: "seek" | "start" | "end" | null = null;
function wavePos(e: PointerEvent): number {
  const rect = els.waveWrap.getBoundingClientRect();
  return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * duration();
}
els.waveWrap.addEventListener("pointerdown", (e) => {
  if (!current || recording) return;
  const sec = wavePos(e);
  const near = (v: number) => Math.abs(v - sec) < Math.max(0.4, duration() * 0.02);
  dragMode = near(edit.trimStart) ? "start" : near(edit.trimEnd) ? "end" : "seek";
  els.waveWrap.setPointerCapture(e.pointerId);
  applyDrag(sec);
});
els.waveWrap.addEventListener("pointermove", (e) => { if (dragMode) applyDrag(wavePos(e)); });
els.waveWrap.addEventListener("pointerup", () => { dragMode = null; persistEdit(); });
function applyDrag(sec: number): void {
  if (dragMode === "start") edit.trimStart = Math.min(sec, edit.trimEnd - 0.05);
  else if (dragMode === "end") edit.trimEnd = Math.max(sec, edit.trimStart + 0.05);
  else playhead = sec;
  syncEditUi();
}
function updateTimeChip(): void {
  els.timeChip.textContent = recording
    ? `${fmtTime(recElapsed())} ●`
    : `${fmtTime(playhead)} / ${fmtTime(duration())}`;
}

// ---------- recording ----------
let recording = false;
let paused = false;
let stream: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
let workletNode: AudioWorkletNode | null = null;
let analyser: AnalyserNode | null = null;
let recAsset: Asset | null = null;
let recOffset = 0;
let recFrames = 0;
let recStartedAt = 0;
let pausedTotal = 0;
let pauseStartedAt = 0;
let livePeaks = new Float32Array(0);
let livePeakBuf: number[] = [];
let levelRaf = 0;
let wakeLock: WakeLockSentinel | null = null;
let writeChain: Promise<unknown> = Promise.resolve();

function recElapsed(): number {
  if (!recording) return 0;
  const now = paused ? pauseStartedAt : performance.now();
  return Math.max(0, (now - recStartedAt - pausedTotal) / 1000);
}
function setPreset(p: Preset): void {
  preset = p;
  els.presetNote.textContent = PRESETS[p].note;
  for (const b of els.presetSeg.querySelectorAll("button"))
    b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.preset === p));
}
els.presetSeg.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button");
  if (b?.dataset.preset) setPreset(b.dataset.preset as Preset);
});
setPreset("meeting");

async function refreshMics(): Promise<void> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === "audioinput");
    const currentVal = els.mic.value;
    els.mic.replaceChildren(new Option("既定のマイク", ""));
    mics.forEach((d, i) => els.mic.append(new Option(d.label || `マイク ${i + 1}`, d.deviceId)));
    els.mic.value = currentVal;
  } catch { /* permission not granted yet */ }
}
async function startRecording(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    toast("このブラウザではマイク録音が使えません。音声ファイルを開いて編集できます。");
    return;
  }
  stopPlayback();
  const conf = PRESETS[preset];
  const constraints: MediaTrackConstraints = { ...conf.constraints };
  if (els.mic.value) constraints.deviceId = { exact: els.mic.value };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    toast(name === "NotAllowedError"
      ? "マイクの使用が許可されませんでした。ブラウザのサイト設定でマイクを許可してください。"
      : "マイクを開始できませんでした。他のアプリが使用中でないか確認してください。");
    return;
  }
  void refreshMics();
  audioCtx = new AudioContext();
  await audioCtx.resume();
  const sampleRate = audioCtx.sampleRate;
  const channels = conf.channels;
  const typed = els.title.value.trim();
  const title = typed && typed !== "新しい録音" && typed !== current?.name
    ? typed : `録音 ${formatDateTime(Date.now())}`;
  recAsset = await createAsset({
    name: title, kind: "audio", mime: "audio/x-pcm", appId: "voice",
    meta: { pcm: true, sampleRate, channels, preset, recording: true },
  });
  recOffset = 0; recFrames = 0; livePeakBuf = []; livePeaks = new Float32Array(0);
  const source = audioCtx.createMediaStreamSource(stream);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  try {
    const blobUrl = URL.createObjectURL(new Blob([workletSource], { type: "text/javascript" }));
    await audioCtx.audioWorklet.addModule(blobUrl);
    URL.revokeObjectURL(blobUrl);
    workletNode = new AudioWorkletNode(audioCtx, "pcm-capture", {
      numberOfInputs: 1, numberOfOutputs: 0, channelCount: channels,
    });
    workletNode.port.onmessage = (e: MessageEvent<{ channels: Float32Array[] }>) => {
      if (paused) return;
      const chans = e.data.channels.slice(0, channels);
      while (chans.length < channels) chans.push(chans[0]!);
      const interleaved = interleave(chans);
      const int16 = floatToInt16(interleaved);
      recFrames += chans[0]!.length;
      // live peaks at 100/sec
      const bucket = Math.max(1, Math.floor(sampleRate / 100));
      for (let f = 0; f < chans[0]!.length; f += bucket) {
        let min = 1, max = -1;
        for (let i = f; i < Math.min(chans[0]!.length, f + bucket); i++)
          for (const ch of chans) { const v = ch[i]!; if (v < min) min = v; if (v > max) max = v; }
        livePeakBuf.push(min === 1 ? 0 : min, max === -1 ? 0 : max);
      }
      livePeaks = new Float32Array(livePeakBuf.slice(-100 * 60 * 2));
      const copy = int16.buffer.slice(0) as ArrayBuffer;
      const offset = recOffset;
      recOffset += copy.byteLength;
      writeChain = writeChain.then(() => appendBlob(recAsset!.id, copy, offset)).catch(() => undefined);
    };
    source.connect(workletNode);
  } catch {
    toast("録音エンジンを開始できませんでした");
    await cleanupRecording(false);
    return;
  }
  recording = true; paused = false;
  recStartedAt = performance.now(); pausedTotal = 0;
  els.record.classList.add("recording");
  els.record.setAttribute("aria-label", "録音を停止して保存");
  els.pause.disabled = false;
  els.waveEmpty.hidden = true;
  setSaveState("録音中…自動保存しています");
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
  levelLoop();
  syncEditUi();
}
function levelLoop(): void {
  cancelAnimationFrame(levelRaf);
  const buf = new Float32Array(1024);
  const tick = () => {
    if (!recording) return;
    if (analyser && !paused) {
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      const db = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
      els.levelBar.style.width = `${Math.min(100, Math.max(0, (db + 60) / 60 * 100))}%`;
      els.levelDb.textContent = Number.isFinite(db) ? `${db.toFixed(0)} dB` : "-∞ dB";
    }
    updateTimeChip();
    drawWave();
    levelRaf = requestAnimationFrame(tick);
  };
  tick();
}
async function cleanupRecording(keep: boolean): Promise<void> {
  cancelAnimationFrame(levelRaf);
  try { workletNode?.disconnect(); } catch { /* noop */ }
  workletNode = null; analyser = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (audioCtx) { await audioCtx.close().catch(() => undefined); audioCtx = null; }
  try { await wakeLock?.release(); } catch { /* noop */ }
  wakeLock = null;
  recording = false; paused = false;
  els.record.classList.remove("recording");
  els.pause.disabled = true;
  els.levelBar.style.width = "0%";
  if (!keep && recAsset) {
    const { deleteAssetForever } = await import("@tp/core");
    await deleteAssetForever(recAsset.id);
    recAsset = null;
  }
}
async function stopRecording(): Promise<void> {
  if (!recording || !recAsset) return;
  const asset = recAsset;
  const frames = recFrames;
  const sampleRate = Number(asset.meta.sampleRate ?? 48000);
  await writeChain;
  await cleanupRecording(true);
  recAsset = null;
  asset.size = recOffset;
  asset.meta = { ...asset.meta, recording: false, durationSec: frames / sampleRate };
  await updateAsset(asset);
  setSaveState("保存済み（tools-proストレージ）");
  toast(`録音を保存しました（${formatDuration(frames / sampleRate)}）`);
  await refreshList(asset.id);
}
els.record.addEventListener("click", () => {
  if (recording) void stopRecording();
  else void startRecording();
});
els.pause.addEventListener("click", () => {
  if (!recording) return;
  paused = !paused;
  if (paused) { pauseStartedAt = performance.now(); els.pause.innerHTML = icon("play"); }
  else { pausedTotal += performance.now() - pauseStartedAt; els.pause.innerHTML = icon("pause"); }
  els.pause.setAttribute("aria-label", paused ? "録音を再開" : "一時停止");
});

// ---------- playback ----------
let playCtx: AudioContext | null = null;
let playSource: AudioBufferSourceNode | null = null;
let playStartedAt = 0;
let playFrom = 0;
let playRaf = 0;
function stopPlayback(): void {
  cancelAnimationFrame(playRaf);
  try { playSource?.stop(); } catch { /* noop */ }
  playSource = null;
  els.play.innerHTML = icon("play");
  els.play.setAttribute("aria-label", "再生");
}
async function togglePlay(): Promise<void> {
  if (playSource) { stopPlayback(); return; }
  if (!pcm || !current) return;
  playCtx ??= new AudioContext();
  await playCtx.resume();
  const start = Math.max(edit.trimStart, Math.min(playhead, edit.trimEnd - 0.01));
  const from = playhead >= edit.trimEnd - 0.05 || playhead < edit.trimStart ? edit.trimStart : start;
  const frames = Math.floor((edit.trimEnd - from) * info.sampleRate);
  if (frames <= 0) return;
  const buffer = playCtx.createBuffer(info.channels, frames, info.sampleRate);
  const startFrame = Math.floor(from * info.sampleRate);
  for (let c = 0; c < info.channels; c++) {
    const ch = buffer.getChannelData(c);
    for (let f = 0; f < frames; f++) ch[f] = pcm[(startFrame + f) * info.channels + c]! / 32768;
  }
  const src = playCtx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = Number(els.speed.value);
  src.connect(playCtx.destination);
  playFrom = from;
  playStartedAt = playCtx.currentTime;
  playSource = src;
  els.play.innerHTML = icon("pause");
  els.play.setAttribute("aria-label", "一時停止");
  src.onended = () => {
    if (playSource !== src) return;
    playSource = null;
    els.play.innerHTML = icon("play");
    playhead = edit.trimEnd;
    drawWave(); updateTimeChip();
    if (els.loop.checked) { playhead = edit.trimStart; void togglePlay(); }
  };
  src.start();
  const tick = () => {
    if (!playSource || !playCtx) return;
    playhead = playFrom + (playCtx.currentTime - playStartedAt) * Number(els.speed.value);
    drawWave(); updateTimeChip();
    playRaf = requestAnimationFrame(tick);
  };
  tick();
}
els.play.addEventListener("click", () => void togglePlay());
els.toStart.addEventListener("click", () => { playhead = edit.trimStart; drawWave(); updateTimeChip(); });

// ---------- edit controls ----------
els.trimStart.addEventListener("input", () => {
  edit.trimStart = Math.min(Number(els.trimStart.value), edit.trimEnd - 0.05);
  playhead = edit.trimStart; syncEditUi(); persistEdit();
});
els.trimEnd.addEventListener("input", () => {
  edit.trimEnd = Math.max(Number(els.trimEnd.value), edit.trimStart + 0.05);
  syncEditUi(); persistEdit();
});
for (const [input, key] of [[els.fadeIn, "fadeIn"], [els.fadeOut, "fadeOut"], [els.gain, "gainDb"]] as const) {
  input.addEventListener("change", () => {
    edit[key] = Number(input.value) || 0;
    persistEdit();
  });
}
els.normalize.addEventListener("change", () => { edit.normalize = els.normalize.checked; persistEdit(); });
els.title.addEventListener("change", async () => {
  if (!current) return;
  current.name = els.title.value.trim() || current.name;
  els.title.value = current.name;
  await updateAsset(current);
  persistEdit();
  await refreshList();
});
els.favorite.addEventListener("click", async () => {
  if (!current) return;
  current.favorite = !current.favorite;
  await updateAsset(current);
  syncEditUi(); await refreshList();
});
els.duplicate.addEventListener("click", async () => {
  if (!current) return;
  const copy = await duplicateAsset(current.id);
  toast("複製しました");
  await refreshList(copy.id);
});
els.del.addEventListener("click", async () => {
  if (!current) return;
  const ok = await confirmDialog({
    title: "ゴミ箱へ移動しますか？",
    body: `「${current.name}」をゴミ箱へ移動します。メディアフォルダから復元できます。`,
    okLabel: "ゴミ箱へ", danger: true,
  });
  if (!ok) return;
  await trashAsset(current.id);
  current = null; project = null; pcm = null; peaks = null;
  info = { sampleRate: 48000, channels: 1, frames: 0 };
  edit = freshEdit(); playhead = 0;
  els.title.value = "新しい録音";
  syncEditUi();
  await refreshList();
});

// ---------- import ----------
async function importFile(file: File): Promise<void> {
  setSaveState(`「${file.name}」を取り込み中…`);
  try {
    const ctx = new OfflineAudioContext(2, 1, 48000);
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    const channels = Math.min(2, decoded.numberOfChannels);
    const chans: Float32Array[] = [];
    for (let c = 0; c < channels; c++) chans.push(decoded.getChannelData(c));
    const int16 = floatToInt16(interleave(chans));
    const name = file.name.replace(/\.[^.]+$/, "");
    const asset = await createAsset({
      name, kind: "audio", mime: "audio/x-pcm", appId: "voice",
      meta: {
        pcm: true, sampleRate: decoded.sampleRate, channels,
        durationSec: decoded.duration, importedFrom: file.name,
      },
    }, int16.buffer.slice(0) as ArrayBuffer);
    toast(`「${file.name}」を取り込みました`);
    await refreshList(asset.id);
  } catch {
    toast(`「${file.name}」は読み込めませんでした。対応形式（WAV/MP3/M4A/Ogg等）か確認してください。`);
    setSaveState("準備完了");
  }
}
const openDialog = $<HTMLDialogElement>("open-dialog");
async function renderOpenMedia(): Promise<void> {
  const list = $("open-media-list");
  const media = (await listAssets({ kind: "audio" })).filter((a) => a.meta.pcm === true);
  $("open-media-empty").hidden = media.length > 0;
  list.replaceChildren();
  for (const a of media) {
    const b = el("button", "rec-item");
    b.innerHTML = `<span class="name">${esc(a.name)}</span><span class="meta">${formatDateTime(a.createdAt)} ・ ${formatBytes(a.size)}</span>`;
    b.addEventListener("click", () => { openDialog.close(); void openAsset(a.id); });
    list.append(b);
  }
}
$("import-btn").addEventListener("click", () => { void renderOpenMedia(); openDialog.showModal(); });
$("open-close").addEventListener("click", () => openDialog.close());
$("open-device").addEventListener("click", async () => {
  const files = await pickFiles("audio/*");
  openDialog.close();
  if (files[0]) await importFile(files[0]);
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files[0];
  if (file) void importFile(file);
});
document.addEventListener("paste", (e) => {
  const file = e.clipboardData?.files[0];
  if (file && file.type.startsWith("audio/")) void importFile(file);
});

// ---------- export ----------
const exportDialog = $<HTMLDialogElement>("export-dialog");
const formatSelect = $<HTMLSelectElement>("format-select");
for (const [key, f] of Object.entries(FORMAT_INFO)) formatSelect.append(new Option(f.label, key));
formatSelect.value = "mp3";
function syncExportUi(): void {
  const format = formatSelect.value as ExportFormat;
  $("format-note").textContent = FORMAT_INFO[format].note;
  $("bitrate-field").hidden = ["wav", "flac", "aiff"].includes(format);
  $("wavbits-field").hidden = format !== "wav";
  const sec = Math.max(0, edit.trimEnd - edit.trimStart);
  const bitrate = Number(($<HTMLSelectElement>("bitrate-select")).value);
  const est = format === "wav" || format === "aiff"
    ? sec * info.sampleRate * info.channels * 2
    : format === "flac" ? sec * info.sampleRate * info.channels * 2 * 0.55
    : sec * bitrate * 1000 / 8;
  $("export-estimate").textContent =
    `長さ ${formatDuration(sec)} ・ 推定サイズ 約${formatBytes(est)}${edit.markers.length ? ` ・ マーカー ${edit.markers.length}件` : ""}`;
}
formatSelect.addEventListener("change", syncExportUi);
$<HTMLSelectElement>("bitrate-select").addEventListener("change", syncExportUi);
els.exportOpen.addEventListener("click", () => { syncExportUi(); exportDialog.showModal(); });
$("export-cancel").addEventListener("click", () => exportDialog.close());

async function buildExport(): Promise<{ blob: Blob; filename: string }> {
  if (!pcm || !current) throw new Error("録音が選択されていません");
  const format = formatSelect.value as ExportFormat;
  const rendered = renderPcm(pcm, info, { startSec: edit.trimStart, endSec: edit.trimEnd }, {
    fadeInSec: edit.fadeIn, fadeOutSec: edit.fadeOut,
    gainDb: edit.gainDb, normalize: edit.normalize,
  });
  const renderedInfo: PcmInfo = {
    sampleRate: info.sampleRate, channels: info.channels,
    frames: Math.floor(rendered.length / info.channels),
  };
  const markers = edit.markers
    .filter((m) => m.atSec >= edit.trimStart && m.atSec <= edit.trimEnd)
    .map((m) => ({ ...m, atSec: m.atSec - edit.trimStart }));
  const base = safeFilename(current.name);
  const filename = `${base}.${FORMAT_INFO[format].ext}`;
  let blob: Blob;
  if (format === "wav") {
    blob = encodeWav(rendered, renderedInfo, {
      bits: Number(($<HTMLSelectElement>("wavbits-select")).value) as 16 | 24 | 32,
      markers, title: current.name,
    });
  } else if (format === "aiff") {
    blob = encodeAiff(rendered, renderedInfo);
  } else {
    const progress = $<HTMLProgressElement>("export-progress");
    progress.hidden = false; progress.value = 0;
    try {
      const { encodeWithMediabunny } = await import("./exporter");
      blob = await encodeWithMediabunny(format, rendered, renderedInfo, {
        bitrateKbps: Number(($<HTMLSelectElement>("bitrate-select")).value),
        title: current.name,
        onProgress: (r) => { progress.value = r; },
      });
    } finally { progress.hidden = true; }
  }
  if (($<HTMLInputElement>("cue-check")).checked && markers.length && format !== "wav") {
    const cue = new Blob([cueSheet(current.name, filename, markers)], { type: "text/plain" });
    await shareOrDownload(cue, `${base}.cue`);
  }
  return { blob, filename };
}
async function runExport(mode: "device" | "media"): Promise<void> {
  const buttons = [$("export-download"), $("export-save-media")] as HTMLButtonElement[];
  buttons.forEach((b) => { b.disabled = true; });
  setSaveState("書き出し中…");
  try {
    const { blob, filename } = await buildExport();
    if (mode === "device") {
      await shareOrDownload(blob, filename);
      toast(`${filename} を保存しました（${formatBytes(blob.size)}）`);
    } else {
      await createAsset({
        name: filename, kind: "audio", mime: blob.type, appId: "voice",
        meta: { derivedFrom: current?.id, exportFormat: formatSelect.value },
      }, await blob.arrayBuffer());
      toast(`${filename} をtools-proストレージへ保存しました`);
    }
    setSaveState("保存済み（tools-proストレージ）");
    exportDialog.close();
  } catch (e) {
    toast(e instanceof Error ? e.message : "書き出しに失敗しました");
    setSaveState("書き出しに失敗しました");
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}
$("export-download").addEventListener("click", () => void runExport("device"));
$("export-save-media").addEventListener("click", () => void runExport("media"));

// ---------- keyboard ----------
document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  if (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable) return;
  if (e.code === "Space") { e.preventDefault(); if (!recording) void togglePlay(); }
  else if (e.key.toLowerCase() === "r" && !e.metaKey && !e.ctrlKey) {
    if (recording) void stopRecording(); else void startRecording();
  } else if (e.key.toLowerCase() === "m") addMarker();
});
window.addEventListener("pagehide", () => { if (project) void saveProject(project); });

// ---------- init ----------
void (async () => {
  const caps = await detectCapabilities(probeStorage);
  els.capState.textContent = caps.opfs
    ? "OPFS保存対応"
    : caps.indexedDb ? "ブラウザ内保存（OPFS不可のため代替保存）" : "保存不可モード：書き出しで保管してください";
  if (!caps.mediaRecorder && !caps.audioWorklet)
    els.transportNote.textContent = "このブラウザでは録音が使えません。音声ファイルを開いて編集・書き出しはできます。";
  const est = await storageEstimate();
  if (est.quota && est.usage / est.quota > 0.85)
    toast("ストレージ容量が逼迫しています。メディアフォルダで整理してください。");
  await refreshMics();
  const params = new URLSearchParams(location.search);
  const assetId = params.get("asset");
  const projectId = params.get("project");
  await refreshList();
  if (assetId) await openAsset(assetId);
  else if (projectId) {
    const p = await getProject(projectId);
    if (p?.assetId) await openAsset(p.assetId);
  } else if (assets[0]) await openAsset(assets[0].id);
  else syncEditUi();
})();
