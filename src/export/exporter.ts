// Export GIF, PNG (archive ZIP) et vidéo : dessine chaque frame du plan d'export (décor et
// personnages visibles, sans aide d'édition) dans un canvas hors écran, l'encode, puis remet le
// fichier à `download`. Navigateur uniquement.

import type { AppEventBus } from '../core/events';
import type { Session } from '../core/session';
import type { Store } from '../core/store';
import type { ExportFormat, Project } from '../core/types';
import type { DrawingSurface } from '../drawing/surface';
import type { AssetImages } from '../environment/asset-images';
import type { ObjectImages } from '../environment/object-images';
import { composeBackground } from '../environment/background-surface';
import { deriveSequence, type SequenceFrame } from '../model/sequence';
import { aspectRatio } from '../core/formats';
import { fitWorldHeight } from '../render/camera';
import { paintScene, type SceneImages } from '../render/canvas2d';
import { EXPORT_COLORS, parseHexColor } from '../render/color';
import { buildSceneLayers, NO_SELECTION } from '../render/scene-layers';
import { exportFileName, pickVideoFormat, planDuration, planExport, type ExportPlan } from './export-plan';
import { encodeGif } from './gif';
import { zipFiles } from './zip';


/** Intervalle auquel l'enregistreur vidéo livre ses données, en millisecondes. */
const VIDEO_CHUNK_MS = 100;

export interface ExporterOptions {
  bus: AppEventBus;
  store: Store;
  /** Remet le fichier à l'utilisateur (téléchargement). */
  download: (blob: Blob, filename: string) => void;
  /** Calque de dessin du décor. */
  drawing: DrawingSurface;
  /** Images de l'arrière-plan (v2.1), recomposé à la résolution de l'export. */
  images: AssetImages;
  /** Images des objets importés (v2.4), décodées pour chaque export : modifier le projet pendant ce temps ne le change pas. */
  createObjects: () => ObjectImages;
  /** Après un export réussi (pour conserver la vidéo dans l'app). */
  onExported?: (result: ExportResult, project: Project) => void;
}

interface Exported {
  blob: Blob;
  extension: string;
}

/** Fichier exporté, prêt à être téléchargé (et conservé dans « Mes vidéos » pour un GIF ou une vidéo). */
export interface ExportResult {
  blob: Blob;
  filename: string;
  /** Extension réelle : « mp4 », « webm » (navigateur sans MP4), « gif » ou « zip ». */
  extension: string;
  /** Durée, en secondes. */
  duration: number;
}

/** Exporte un projet : dessine chaque frame du plan d'export dans un canvas hors écran, puis l'encode. */
export async function exportProject(
  project: Project,
  format: ExportFormat,
  { drawing, images, createObjects, onProgress }: Pick<ExporterOptions, 'drawing' | 'images' | 'createObjects'> & { onProgress: (progress: number) => void },
): Promise<ExportResult> {
  const objects = createObjects();
  const plan = planExport(project, deriveSequence(project), format);
  // Le calque de dessin et les images des objets doivent être entièrement décodés avant la première image.
  await Promise.all([drawing.sync(project.environment.drawing.tiles), objects.sync(project)]);
  // L'arrière-plan est composé une fois, à la résolution de l'export (pas à chaque image).
  const backdrop = await composeBackground(project.environment.background, project.format, images);
  const paint: Painter = (context, frame, background) => drawFrame(context, project, frame, background, { drawing: { image: drawing.canvas, bounds: drawing.bounds }, asset: objects.get }, backdrop);
  const { blob, extension } = await encoders[format](paint, plan, onProgress).finally(objects.destroy);
  return { blob, extension, filename: exportFileName(project.name, extension), duration: planDuration(plan) };
}

export function connectExporter({ bus, store, download, drawing, images, createObjects, onExported }: ExporterOptions): () => void {
  const setSession = (patch: Partial<Session>): void =>
    store.update((s) => ({ session: { ...s.session, ...patch } }));

  async function run(format: ExportFormat): Promise<void> {
    if (store.state.session.exportProgress !== null) return;
    const project = store.state.project.present;
    setSession({ exportProgress: 0, notice: null });
    try {
      const result = await exportProject(project, format, { drawing, images, createObjects, onProgress: (progress) => setSession({ exportProgress: progress }) });
      download(result.blob, result.filename);
      onExported?.(result, project);
      setSession({ notice: { kind: 'success', code: 'exported', detail: result.filename } });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setSession({ notice: { kind: 'error', code: 'export-failed', detail } });
    } finally {
      setSession({ exportProgress: null });
    }
  }

  return bus.on('export:request', ({ format }) => void run(format));
}

// ---------- Encodeurs par format ----------

/** Dessine une frame ; `background` à `null` : fond transparent (sauf arrière-plan du décor). */
type Painter = (context: CanvasRenderingContext2D, frame: SequenceFrame, background: string | null) => void;
type Encoder = (paint: Painter, plan: ExportPlan, onProgress: (progress: number) => void) => Promise<Exported>;

const encoders: Record<ExportFormat, Encoder> = {
  async gif(paint, plan, onProgress) {
    const { canvas, context } = createCanvas(plan.size, { willReadFrequently: true });
    const frames: Uint8ClampedArray[] = [];
    for (const [i, frame] of plan.frames.entries()) {
      paint(context, frame, EXPORT_COLORS.background);
      frames.push(context.getImageData(0, 0, canvas.width, canvas.height).data);
      onProgress((0.8 * (i + 1)) / plan.frames.length);
      await nextTick();
    }
    const bytes = encodeGif(frames, canvas.width, canvas.height, { delayMs: plan.delayMs, repeat: plan.gifRepeat });
    return { blob: new Blob([bytes], { type: 'image/gif' }), extension: 'gif' };
  },

  async png(paint, plan, onProgress) {
    const { canvas, context } = createCanvas(plan.size);
    const digits = String(plan.frames.length).length;
    const files = [];
    for (const [i, frame] of plan.frames.entries()) {
      paint(context, frame, null);
      const png = await canvasToBlob(canvas, 'image/png');
      files.push({ name: `frame-${String(i + 1).padStart(digits, '0')}.png`, data: new Uint8Array(await png.arrayBuffer()) });
      onProgress((i + 1) / plan.frames.length);
    }
    return { blob: new Blob([zipFiles(files)], { type: 'application/zip' }), extension: 'zip' };
  },

  async mp4(paint, plan, onProgress) {
    const format = typeof MediaRecorder === 'undefined' ? null : pickVideoFormat((type) => MediaRecorder.isTypeSupported(type));
    if (!format) throw new Error("Ce navigateur ne sait pas enregistrer de vidéo");

    const { canvas, context } = createCanvas(plan.size);
    // Capture manuelle : une image de la vidéo par frame, au rythme de l'animation.
    const stream = canvas.captureStream(0);
    const [track] = stream.getVideoTracks();
    if (!(track instanceof CanvasCaptureMediaStreamTrack)) throw new Error('Capture du canvas impossible');
    const recorder = new MediaRecorder(stream, { mimeType: format.mimeType });
    const chunks: Blob[] = [];
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });
    const started = new Promise<void>((resolve) => recorder.addEventListener('start', () => resolve(), { once: true }));
    const stopped = new Promise<void>((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true }));

    // L'enregistreur démarre de façon asynchrone : on attend qu'il tourne avant d'envoyer des images,
    // et on lui demande des morceaux réguliers plutôt qu'un seul à la fin.
    const [first] = plan.frames;
    if (first) paint(context, first, EXPORT_COLORS.background);
    recorder.start(VIDEO_CHUNK_MS);
    await started;
    for (const [i, frame] of plan.frames.entries()) {
      paint(context, frame, EXPORT_COLORS.background);
      track.requestFrame();
      onProgress((i + 1) / plan.frames.length);
      await sleep(plan.delayMs);
    }
    // La dernière image doit durer elle aussi : on la maintient, puis on récupère les données restantes.
    track.requestFrame();
    await sleep(plan.delayMs);
    recorder.requestData();
    recorder.stop();
    await stopped;
    track.stop();

    const blob = new Blob(chunks, { type: format.mimeType.split(';')[0] });
    if (blob.size === 0) throw new Error('La vidéo enregistrée est vide');
    return { blob, extension: format.extension };
  },
};

// ---------- Dessin ----------

function createCanvas(size: { width: number; height: number }, attributes?: CanvasRenderingContext2DSettings): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', attributes);
  if (!context) throw new Error('Canvas 2D indisponible');
  return { canvas, context };
}

/** L'arrière-plan du décor, s'il en a un, remplace le fond par défaut (même en PNG transparent). */
function drawFrame(
  context: CanvasRenderingContext2D,
  project: Project,
  frame: SequenceFrame,
  defaultBackground: string | null,
  images: SceneImages,
  backdrop: HTMLCanvasElement | null,
): void {
  const { width, height } = context.canvas;
  context.clearRect(0, 0, width, height);
  // Le canvas d'export est exactement le cadre : l'arrière-plan le couvre entièrement.
  if (backdrop) {
    context.drawImage(backdrop, 0, 0, width, height);
  } else if (defaultBackground) {
    context.fillStyle = defaultBackground;
    context.fillRect(0, 0, width, height);
  }
  const layers = buildSceneLayers({
    project,
    frame,
    onion: null,
    mode: null,
    selection: NO_SELECTION,
    palette: { stickman: parseHexColor(EXPORT_COLORS.stickman), accent: parseHexColor(EXPORT_COLORS.stickman) },
  });
  // Le canvas a le rapport du format : il montre exactement le cadre.
  const worldHeight = fitWorldHeight({ width, height }, aspectRatio(project.format));
  paintScene(context, { width, height, worldHeight }, layers, images);
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Image PNG impossible'))), type),
  );
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Rend la main au navigateur, pour que la barre d'avancement se mette à jour. */
const nextTick = (): Promise<void> => sleep(0);
