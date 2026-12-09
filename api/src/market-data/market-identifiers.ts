import {
  ExternalPlatform,
  MarketEntityKind,
} from '../../generated/prisma/enums';
import { validateExternalLink } from '../diagnostics/external-link-rules';
import type { MarketIdentifier } from './market-data.port';

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_KINDS: Record<string, MarketEntityKind> = {
  artist: MarketEntityKind.SPOTIFY_ARTIST,
  track: MarketEntityKind.SPOTIFY_TRACK,
  album: MarketEntityKind.SPOTIFY_ALBUM,
};
const YOUTUBE_CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const YOUTUBE_HANDLE = /^@[A-Za-z0-9._-]{3,30}$/;
const YOUTUBE_VIDEO = /^[A-Za-z0-9_-]{11}$/;

function isHost(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function fromSpotify(url: URL): MarketIdentifier | null {
  // Los enlaces cortos (`spotify.link`) piden seguir una redirección: no se
  // resuelven, para no hacer peticiones a partir de lo que escribe el cliente.
  if (!isHost(url.hostname, 'spotify.com')) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  // `open.spotify.com/intl-es/artist/<id>`
  if (segments[0]?.startsWith('intl-')) segments.shift();
  const [type, id] = segments;
  const kind = type ? SPOTIFY_KINDS[type] : undefined;
  if (!kind || !id || !SPOTIFY_ID.test(id)) return null;
  return { kind, externalId: id };
}

function fromYoutube(url: URL): MarketIdentifier | null {
  if (isHost(url.hostname, 'youtu.be')) {
    const id = url.pathname.slice(1);
    return YOUTUBE_VIDEO.test(id)
      ? { kind: MarketEntityKind.YOUTUBE_VIDEO, externalId: id }
      : null;
  }
  if (!isHost(url.hostname, 'youtube.com')) return null;
  const [first, second] = url.pathname.split('/').filter(Boolean);
  if (first === 'channel' && second && YOUTUBE_CHANNEL.test(second)) {
    return { kind: MarketEntityKind.YOUTUBE_CHANNEL, externalId: second };
  }
  if (first && YOUTUBE_HANDLE.test(first)) {
    return { kind: MarketEntityKind.YOUTUBE_HANDLE, externalId: first };
  }
  const video = url.searchParams.get('v');
  if (first === 'watch' && video && YOUTUBE_VIDEO.test(video)) {
    return { kind: MarketEntityKind.YOUTUBE_VIDEO, externalId: video };
  }
  return null;
}

/**
 * Extrae los ids que se consultan al proveedor (OWASP API7): solo de enlaces de
 * Spotify y YouTube que pasan otra vez la validación del diagnóstico, y solo
 * con formatos conocidos. Lo demás se ignora; nunca se consulta una URL.
 */
export function extractMarketIdentifiers(
  links: { platform: ExternalPlatform; url: string }[],
): MarketIdentifier[] {
  const found = new Map<string, MarketIdentifier>();
  for (const link of links) {
    if (
      link.platform !== ExternalPlatform.SPOTIFY &&
      link.platform !== ExternalPlatform.YOUTUBE
    ) {
      continue;
    }
    const validated = validateExternalLink(link.platform, link.url);
    if ('error' in validated) continue;
    const url = new URL(validated.url);
    const identifier =
      link.platform === ExternalPlatform.SPOTIFY
        ? fromSpotify(url)
        : fromYoutube(url);
    if (identifier) {
      found.set(`${identifier.kind}:${identifier.externalId}`, identifier);
    }
  }
  return [...found.values()];
}
