/** Textos de la sección de datos de mercado (PF-114). */

export const MARKET_METRIC_LABELS: Record<string, string> = {
  SPOTIFY_MONTHLY_LISTENERS: "Oyentes mensuales en Spotify",
  SPOTIFY_FOLLOWERS: "Seguidores en Spotify",
  YOUTUBE_SUBSCRIBERS: "Suscriptores en YouTube",
  CATALOG_STREAMS: "Reproducciones acumuladas del catálogo",
};

/** Orden y título de cada lista; `value` dice qué mide la cifra. */
export const MARKET_RANKING_LABELS: Record<
  string,
  { title: string; value?: string }
> = {
  TOP_TRACK: { title: "Canciones principales", value: "Reproducciones" },
  RECORDING: { title: "Desempeño por grabación", value: "Reproducciones" },
  RELEASE: { title: "Lanzamientos vinculados" },
  LINKED_ARTIST: { title: "Artistas vinculados", value: "Oyentes mensuales" },
  PLAYLIST: { title: "Playlists", value: "Seguidores de la playlist" },
  CHART: { title: "Charts" },
  COUNTRY: { title: "Países principales", value: "Oyentes" },
  CITY: { title: "Ciudades principales", value: "Oyentes" },
};

export const MARKET_ENTITY_LABELS: Record<string, string> = {
  SPOTIFY_ARTIST: "Artista de Spotify",
  SPOTIFY_TRACK: "Canción de Spotify",
  SPOTIFY_ALBUM: "Álbum de Spotify",
  YOUTUBE_CHANNEL: "Canal de YouTube",
  YOUTUBE_HANDLE: "Canal de YouTube",
  YOUTUBE_VIDEO: "Video de YouTube",
};

export const MARKET_PROVIDER_LABELS: Record<string, string> = {
  FAKE: "Datos ficticios (sin proveedor)",
};

export const MARKET_ERROR_LABELS: Record<string, string> = {
  PROVIDER_ERROR: "el proveedor respondió con un error",
  UNAVAILABLE: "el proveedor no estaba disponible",
  TIMEOUT: "el proveedor no respondió a tiempo",
  ABANDONED: "la consulta se interrumpió",
  INVALID_DATA: "el proveedor devolvió datos que no se pudieron guardar",
};

/** La advertencia que pide el cliente (guía del Sprint 1, sección E). */
export const MARKET_DATA_WARNING =
  "Son señales públicas para contrastar lo que declara el cliente. El streaming no prueba titularidad, ingresos ni entradas vendidas, y estos datos no cambian el puntaje ni van al informe.";
