import {
  ExternalPlatform,
  MarketEntityKind,
} from '../../generated/prisma/enums';
import { extractMarketIdentifiers } from './market-identifiers';

const ARTIST = '4q3ewBCX7sLwd24euuV69X';

describe('extractMarketIdentifiers', () => {
  it('saca el id de artista, canción y álbum de Spotify, también con intl-', () => {
    expect(
      extractMarketIdentifiers([
        {
          platform: ExternalPlatform.SPOTIFY,
          url: `https://open.spotify.com/intl-es/artist/${ARTIST}?si=abc`,
        },
      ]),
    ).toEqual([{ kind: MarketEntityKind.SPOTIFY_ARTIST, externalId: ARTIST }]);
    expect(
      extractMarketIdentifiers([
        {
          platform: ExternalPlatform.SPOTIFY,
          url: `https://open.spotify.com/track/${ARTIST}`,
        },
      ]),
    ).toEqual([{ kind: MarketEntityKind.SPOTIFY_TRACK, externalId: ARTIST }]);
  });

  it('saca canal, handle y video de YouTube', () => {
    const channel = 'UC' + 'a'.repeat(22);
    expect(
      extractMarketIdentifiers([
        {
          platform: ExternalPlatform.YOUTUBE,
          url: `https://www.youtube.com/channel/${channel}`,
        },
        {
          platform: ExternalPlatform.YOUTUBE,
          url: 'https://youtube.com/@MiBanda',
        },
        {
          platform: ExternalPlatform.YOUTUBE,
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
        {
          platform: ExternalPlatform.YOUTUBE,
          url: 'https://youtu.be/dQw4w9WgXcQ',
        },
      ]),
    ).toEqual([
      { kind: MarketEntityKind.YOUTUBE_CHANNEL, externalId: channel },
      { kind: MarketEntityKind.YOUTUBE_HANDLE, externalId: '@MiBanda' },
      { kind: MarketEntityKind.YOUTUBE_VIDEO, externalId: 'dQw4w9WgXcQ' },
    ]);
  });

  it('nunca devuelve una URL ni consulta enlaces que no se pueden validar (SSRF)', () => {
    expect(
      extractMarketIdentifiers([
        // Enlace corto: pediría seguir una redirección.
        { platform: ExternalPlatform.SPOTIFY, url: 'https://spotify.link/abc' },
        // Dominio que no es de la plataforma.
        {
          platform: ExternalPlatform.SPOTIFY,
          url: `https://evil.example/artist/${ARTIST}`,
        },
        {
          platform: ExternalPlatform.SPOTIFY,
          url: `http://open.spotify.com/artist/${ARTIST}`,
        },
        {
          platform: ExternalPlatform.YOUTUBE,
          url: 'https://127.0.0.1/@MiBanda',
        },
        // Id con formato desconocido.
        {
          platform: ExternalPlatform.SPOTIFY,
          url: 'https://open.spotify.com/artist/../../x',
        },
        {
          platform: ExternalPlatform.YOUTUBE,
          url: 'https://www.youtube.com/user/viejo',
        },
        // Plataformas que no se consultan.
        {
          platform: ExternalPlatform.INSTAGRAM,
          url: 'https://instagram.com/banda',
        },
        { platform: ExternalPlatform.WEBSITE, url: 'https://banda.example' },
      ]),
    ).toEqual([]);
  });

  it('no repite un mismo id', () => {
    const url = `https://open.spotify.com/artist/${ARTIST}`;
    expect(
      extractMarketIdentifiers([
        { platform: ExternalPlatform.SPOTIFY, url },
        { platform: ExternalPlatform.SPOTIFY, url: `${url}?si=x` },
      ]),
    ).toHaveLength(1);
  });
});
