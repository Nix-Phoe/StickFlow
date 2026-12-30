// Durées, tailles de fichiers et noms des formats de vidéo, dans la langue de l'interface.

import { ratioLabel, type VideoFormat } from '../core/formats';
import { currentLanguage, strings } from './strings';

/** Nom du format (le même partout dans l'app). */
export function formatName(format: VideoFormat): string {
  return strings.formats.names[format.preset];
}

export function formatSubtitle(format: VideoFormat): string {
  return strings.formats.subtitles[format.preset];
}

/** Badge d'une carte de projet : « Vertical · 9:16 » (une taille libre montre son rapport réel). */
export function formatBadge(format: VideoFormat): string {
  return strings.formats.badge(formatName(format), ratioLabel(format));
}

/** « 1:16 » : minutes et secondes, la dernière seconde entamée comptant. */
export function formatDuration(seconds: number): string {
  const total = Math.max(1, Math.ceil(seconds - 1e-6));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}


/** « 12,4 Mo » (unités de 1024 octets). */
export function formatBytes(bytes: number): string {
  const units = strings.units.bytes;
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(currentLanguage(), { maximumFractionDigits: 1 }).format(value)} ${units[unit]}`;
}
