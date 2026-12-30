// Vue « Accueil » : retrouver ses projets, en créer (format, modèle), retrouver ses vidéos.
// Elle crée son bus, son store et ses modules au montage, et libère tout à la destruction.

import '../ui/styles/components/home/home.css';

import { createEventBus, type AppEventName } from '../core/events';
import { connectHomeIntents, type HomeIntents } from '../core/home-intents';
import { createHomeState, normalizePreferences, type HomeState } from '../core/home-state';
import type { HomeSection, Route } from '../core/router';
import { Store } from '../core/store';
import { createDrawingSurface, type DrawingSurface } from '../drawing/surface';
import { createAssetImages } from '../environment/asset-images';
import { createObjectImages } from '../environment/object-images';
import { projectAssetIds } from '../model/project-assets';
import { projectThumbnail } from '../render/thumbnail';
import type { ProjectLibrary } from '../storage';
import type { PreferencesStore } from '../storage/preferences';
import type { VideoLibrary } from '../storage/video-store';
import { loadTemplate } from '../templates';
import type { Component } from '../ui/component';
import type { HomeContext, TemplateCatalog } from '../ui/components/home/context';
import { createCreateProjectSheet } from '../ui/components/home/create-project-sheet';
import { createExportSheet } from '../ui/components/home/export-sheet';
import { createFloatingAddButton } from '../ui/components/home/floating-add-button';
import { createHeroBanner } from '../ui/components/home/hero-banner';
import { createHomeFooter } from '../ui/components/home/home-footer';
import { createHomeNotice } from '../ui/components/home/home-notice';
import { createInstallInvite } from '../ui/components/home/install-invite';
import { createProjectGrid } from '../ui/components/home/project-grid';
import { createSettingsSheet } from '../ui/components/home/settings-sheet';
import { createSidebar } from '../ui/components/home/sidebar';
import { createTopBar } from '../ui/components/home/top-bar';
import { createTemplateCarousel } from '../ui/components/home/template-carousel';
import { createVideoGrid } from '../ui/components/home/video-grid';
import { createVideoPlayerSheet } from '../ui/components/home/video-player-sheet';
import { h } from '../ui/dom';
import { downloadBlob } from '../ui/download';
import { applyLanguage } from '../ui/language';
import { currentLanguage, strings } from '../ui/strings';
import type { AssetStore } from '../storage/asset-store';
import type { StorageProtection } from '../storage/storage-protection';
import type { Installer } from '../app/install';
import { applyTheme } from '../ui/theme';
import { createProjectPreviewer } from './project-previewer';
import type { View } from './view-host';

export interface HomeViewOptions {
  section: HomeSection;
  library: ProjectLibrary;
  preferences: PreferencesStore;
  videos: VideoLibrary;
  /** Images d'arrière-plan (v2.1) : aperçus, exports, et suppression avec le dernier projet qui les utilise. */
  assets: AssetStore;
  /** Stockage protégé (v2.2), montré dans les Réglages. */
  protection: StorageProtection;
  /** Installation de la PWA (v2.2), créée au démarrage pour ne pas manquer `beforeinstallprompt`. */
  installer: Installer;
  navigate: (route: Route) => void;
}

/** Composants de chaque section, de haut en bas. */
const SECTIONS: Record<HomeSection, (context: HomeContext) => Component[]> = {
  home: (context) => [
    createHeroBanner(context),
    createTemplateCarousel(context, { variant: 'carousel' }),
    createProjectGrid(context, { variant: 'recent' }),
    createVideoGrid(context, { variant: 'recent' }),
    // En bas de page : elle arrive quand le navigateur le permet, sans rien décaler à l'écran.
    createInstallInvite(context),
    createHomeFooter(),
  ],
  projects: (context) => [createProjectGrid(context, { variant: 'all' })],
  templates: (context) => [createTemplateCarousel(context, { variant: 'all' })],
  videos: (context) => [createVideoGrid(context, { variant: 'all' })],
};

export function createHomeView({ section, library, preferences, videos, assets, protection, installer, navigate }: HomeViewOptions): View {
  const bus = createEventBus();
  const store = new Store<HomeState>(createHomeState(section, normalizePreferences(preferences.load())));
  const images = createAssetImages(assets);
  const createObjects = (): ReturnType<typeof createObjectImages> => createObjectImages(assets);
  const preview = createProjectPreviewer(library, images, createObjects);
  const templates = createTemplateCatalog();
  const context: HomeContext = { bus, store, preview, templates, videoFile: (videoId) => videos.file(videoId) };
  const cleanups: Array<() => void> = [];

  // Calque de dessin des exports lancés depuis l'accueil, créé au premier export.
  let drawing: DrawingSurface | null = null;
  const exportDrawing = (): DrawingSurface => {
    drawing ??= createDrawingSurface();
    return drawing;
  };
  const intents: HomeIntents = connectHomeIntents({
    bus,
    store,
    library,
    preferences,
    navigate,
    templates,
    // Lus à chaque création : la langue peut changer entre-temps.
    names: {
      get project() {
        return strings.defaultProjectName;
      },
      get character() {
        return strings.characters.defaultName(1);
      },
    },
    // Un projet importé avec des images ou un dessin : sa carte génère la vignette, une fois tout décodé.
    thumbnail: (project) =>
      projectAssetIds(project).length > 0 || Object.keys(project.environment.drawing.tiles).length > 0 ? null : projectThumbnail(project),
    // Les encodeurs (GIF, ZIP, vidéo) ne sont chargés qu'au premier export.
    exportProject: async (project, format, onProgress) =>
      (await import('../export/exporter')).exportProject(project, format, { drawing: exportDrawing(), images, createObjects, onProgress }),
    download: ({ blob, filename }) => downloadBlob(blob, filename),
    videos,
    assets,
    protection,
    installer,
    // Fichiers « .stickflow » (v2.2) : fflate n'est chargé qu'au premier export ou import.
    archive: {
      write: async ({ projects, assets: images }) => {
        const { writeProjectArchive } = await import('../storage/project-archive');
        return new Blob([await writeProjectArchive(projects, images, { app: __APP_VERSION__ })], { type: 'application/zip' });
      },
      read: async (file) => (await import('../storage/project-archive')).readProjectArchive(new Uint8Array(await file.arrayBuffer())),
    },
    estimateStorage: estimateStorage,
  });
  cleanups.push(
    intents.disconnect,
    preview.destroy,
    images.destroy,

    // Journal des événements, en développement seulement (retiré du build de production).
    import.meta.env.DEV
      ? bus.onAny((type, payload) => {
          if (!QUIET_EVENTS.has(type as AppEventName)) console.info(`[event] ${String(type)}`, payload ?? '');
        })
      : () => undefined,
    store.watch((s) => s.preferences.theme, applyTheme),
  );

  const content = h('div', { class: 'home__content' });
  const main = h('main', { class: 'home__main', id: 'home-main', tabindex: -1 }, [content]);
  const root = h('div', { class: 'home' });

  let sectionComponents: Component[] = [];
  function showSection(next: HomeSection): void {
    sectionComponents.forEach((component) => component.destroy());
    sectionComponents = SECTIONS[next](context);
    sectionComponents.forEach((component) => component.mount(content));
    main.scrollTop = 0;
    document.title = next === 'home' ? strings.documentTitle.home : `${strings.home.sections[next]} · ${strings.appName}`;
  }

  let uiCleanups: Array<() => void> = [];
  function buildUi(): void {
    // Dans l'ordre de lecture : barre latérale, contenu, bouton « + », feuilles, messages.
    const sidebar = createSidebar(context);
    sidebar.mount(root);
    root.append(main);
    const topBar = createTopBar(context);
    topBar.mount(content);
    const rest = [
      createFloatingAddButton,
      createCreateProjectSheet,
      createExportSheet,
      createVideoPlayerSheet,
      createSettingsSheet,
      createHomeNotice,
    ].map((create) => create(context));
    rest.forEach((component) => component.mount(root));
    uiCleanups = [...[sidebar, topBar, ...rest].map((component) => () => component.destroy()), store.watch((s) => s.section, showSection)];
  }
  function clearUi(): void {
    sectionComponents.forEach((component) => component.destroy());
    sectionComponents = [];
    uiCleanups.reverse().forEach((cleanup) => cleanup());
    uiCleanups = [];
  }

  /**
   * Changer de langue (v2.5) reconstruit l'interface. L'état de l'accueil est gardé ; la feuille ouverte
   * (les Réglages) est rouverte une fois dans la page, car un `<dialog>` ne s'ouvre pas avant.
   * Attend la fin de la notification en cours, dont les composants font partie.
   */
  let destroyed = false;
  function switchLanguage(): void {
    queueMicrotask(() => {
      const { language } = store.state.preferences;
      if (destroyed || language === currentLanguage()) return;
      applyLanguage(language);
      const { scrollTop } = main;
      const { sheet } = store.state;
      store.update({ sheet: null });
      clearUi();
      buildUi();
      main.scrollTop = scrollTop;
      store.update({ sheet });
      root.querySelector<HTMLElement>('.settings__language [aria-checked="true"]')?.focus();
    });
  }

  return {
    mount(parent) {
      parent.append(root);
      buildUi();
      cleanups.push(store.watch((s) => s.preferences.language, switchLanguage));
    },
    update(route) {
      if (route.name === 'editor') return false;
      if (route.name === store.state.section) return true;
      store.update({ section: route.name, query: '' });
      // Les listes ont pu changer ailleurs (autre onglet) : on les relit en changeant de section.
      void intents.refresh();
      return true;
    },
    destroy() {
      destroyed = true;
      clearUi();
      cleanups.reverse().forEach((cleanup) => cleanup());
      root.remove();
    },
  };
}

const QUIET_EVENTS: ReadonlySet<AppEventName> = new Set(['home:search']);

/** Espace utilisé et disponible pour l'app, si le navigateur le dit. */
async function estimateStorage(): Promise<{ usage: number; quota: number } | null> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    return estimate?.usage !== undefined && estimate.quota !== undefined ? { usage: estimate.usage, quota: estimate.quota } : null;
  } catch {
    return null;
  }
}

/** Modèles de départ et leurs vignettes (calculées une fois). */
function createTemplateCatalog(): TemplateCatalog {
  const thumbnails = new Map<string, string | null>();
  return {
    load: loadTemplate,
    thumbnail(templateId) {
      if (!thumbnails.has(templateId)) {
        const template = loadTemplate(templateId);
        thumbnails.set(templateId, template ? projectThumbnail(template) : null);
      }
      return thumbnails.get(templateId) ?? null;
    },
  };
}
