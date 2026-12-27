import type { Coordinates, Destination } from '@/types';
import { fetchOpenData } from './openData';

/** Lo que Wikipedia sabe de un destino. Todo es opcional: si no hay foto, no se inventa. */
export type PlaceInfo = Pick<
  Destination,
  'imageUrl' | 'imageCredit' | 'imageLink' | 'coordinates'
>;

interface WikiPage {
  title: string;
  missing?: boolean;
  index?: number;
  pageimage?: string;
  images?: { title: string }[];
  langlinks?: { title: string }[];
  coordinates?: Coordinates[];
  pageprops?: { disambiguation?: string };
}

interface WikiResponse {
  continue?: Record<string, string>;
  query?: {
    pages?: WikiPage[];
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
  };
}

interface CommonsResponse {
  query?: {
    categorymembers?: { title: string }[];
    pages?: {
      title: string;
      imageinfo?: {
        width: number;
        height: number;
        thumburl?: string;
        descriptionurl: string;
        extmetadata?: Record<string, { value: string } | undefined>;
      }[];
    }[];
  };
}

const TIMEOUT_MS = 6000;
const MAX_CONTINUE = 4;
const PHOTOS_PER_PLACE = 6;
/** Máximo de consultas simultáneas que recomienda Wikimedia. */
const MAX_PARALLEL = 3;

/** Los artículos mezclan paisajes con mapas, escudos, retratos o grabados antiguos. */
const NOT_A_VIEW =
  /(?<![a-z])(maps?|mapa|kart|logo|flag|bandera|coat|escudo|kommune|montage|collage|locat\w*|plan|diagram|poster|stamps?|sign|iss\d*|satellit\w*|aerodrome|airport|station|stasjon|bahnhof|portrait|medal|team|relief|chart|graph|(?:mini|midi|auto)?bus(?:es)?|taxi|metro|tram|train|hospital|school|stadium|estadio|statue|president\w*|minister|census|topograph\w*|icon|symbol|seal|banknote|coin|manifestaci\w*|protest)(?![a-z])/i;
const OLD_YEAR = /(?<!\d)(1[0-8]\d\d|19[0-6]\d)(?!\d)/;

/**
 * Palabras que suelen aparecer en el nombre de una foto según la actividad del viaje, y si conviene
 * mirar también la categoría del lugar: ahí hay nieve, pero en las playas hay de todo.
 */
const ACTIVITY_WORDS: Array<[trip: RegExp, file: RegExp, useCategory: boolean]> = [
  [/ski|esqu|snow|nieve/i, /ski(?![lnf])|snow|slope|piste|winter|vinter|nieve|invierno|gondola|chairlift/i, true],
  [/beach|playa|diving|buceo|surf/i, /beach|playa|strand|coast|lagoon|bah[ií]a|\bbay\b|island|isla/i, false],
];

export const normalizeName = (text: string): string =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ── Wikipedia ─────────────────────────────────────────────────────────────────

/** Artículos por título pedido. Una sola consulta sirve para toda la lista de destinos. */
async function fetchPages(lang: 'es' | 'en', titles: string[]): Promise<Map<string, WikiPage>> {
  const byTitle = new Map<string, WikiPage>();
  const resolved = new Map<string, string>();
  let next: Record<string, string> = {};

  for (let i = 0; i < MAX_CONTINUE; i++) {
    const data = await fetchOpenData<WikiResponse>(
      `https://${lang}.wikipedia.org/w/api.php`,
      {
        action: 'query', format: 'json', formatversion: '2', redirects: '1',
        titles: titles.join('|'),
        prop: 'pageimages|images|langlinks|coordinates|pageprops',
        piprop: 'name', pilimit: '50', imlimit: '500', lllang: 'en', lllimit: '50',
        colimit: '50', ppprop: 'disambiguation',
        ...next,
      },
      TIMEOUT_MS
    );
    for (const { from, to } of [...(data.query?.normalized ?? []), ...(data.query?.redirects ?? [])]) {
      resolved.set(from, to);
    }
    for (const page of data.query?.pages ?? []) {
      const previous = byTitle.get(page.title);
      byTitle.set(page.title, {
        ...previous, ...page,
        images: [...(previous?.images ?? []), ...(page.images ?? [])],
      });
    }
    if (!data.continue) break;
    next = data.continue;
  }

  const follow = (title: string, depth = 0): string =>
    depth < 3 && resolved.has(title) ? follow(resolved.get(title)!, depth + 1) : title;
  return new Map(titles.flatMap((title) => {
    const page = byTitle.get(follow(title));
    return page ? [[title, page] as const] : [];
  }));
}

const isPlace = (page?: WikiPage): page is WikiPage =>
  Boolean(page && !page.missing && !page.pageprops && page.coordinates?.length);

/** El artículo existe, aunque no tenga coordenadas o el nombre sea ambiguo. */
const exists = (page?: WikiPage): boolean => Boolean(page && !page.missing);

/** "Isla de Barbados" es "Barbados" en Wikipedia: se quita lo que solo describe el tipo de lugar. */
const GENERIC_PREFIX = /^(islas?|parque nacional( natural)?) (de )?(la |las |los |el |del )?/i;
const GENERIC_WORDS = /^(islas?|islands?|parques?|nacional|natural|national|park|de|del|la|las|los|el|the|of)$/;
const coreName = (name: string): string => {
  const core = name.replace(GENERIC_PREFIX, '');
  return core.charAt(0).toUpperCase() + core.slice(1);
};
const coreWords = (name: string): string =>
  normalizeName(name.replace(/\(.*\)/, '')).split(' ').filter((w) => !GENERIC_WORDS.test(w)).sort().join(' ');

/** Para nombres ambiguos o que no coinciden con un título. */
async function searchTitle(
  lang: 'es' | 'en',
  name: string,
  country: string
): Promise<{ title?: string; related: boolean }> {
  const data = await fetchOpenData<WikiResponse>(
    `https://${lang}.wikipedia.org/w/api.php`,
    {
      action: 'query', format: 'json', formatversion: '2', generator: 'search',
      gsrsearch: `${name} ${country}`.trim(), gsrlimit: '6',
      prop: 'coordinates|pageprops', colimit: '6', ppprop: 'disambiguation',
    },
    TIMEOUT_MS
  );
  const wanted = normalizeName(name);
  const core = coreWords(name);
  const results = (data.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const pages = results.filter(isPlace);
  const match =
    pages.find((page) => normalizeName(page.title).startsWith(wanted)) ??
    pages.find((page) => core && coreWords(page.title) === core);
  // "Laponia finlandesa" no coincide con "Laponia (Finlandia)", pero indica que el lugar existe.
  const words = core.split(' ').filter((word) => word.length > 4);
  const related = results.some((page) => coreWords(page.title).split(' ').some((word) => words.includes(word)));
  return { title: match?.title, related };
}

// ── Elección de la foto ───────────────────────────────────────────────────────

const logError = (err: unknown) =>
  console.error('[SAFAGO] Fotos:', err instanceof Error ? err.message : err);

const fileName = (title: string): string => title.replace(/^[^:]+:/, '').replace(/_/g, ' ');

const wordsFor = (activity: string | null) =>
  ACTIVITY_WORDS.find(([trip]) => activity && trip.test(activity));

const isView = (file: string) => /\.jpe?g$/i.test(file) && !NOT_A_VIEW.test(file);

function rankPhotos(name: string, pages: WikiPage[], activity: string | null): string[] {
  const names = [name, ...pages.map((p) => p.title.replace(/\(.*\)/, ''))].map(normalizeName);
  const words = wordsFor(activity)?.[1];

  const leads = pages.flatMap((p) => (p.pageimage ? [fileName(p.pageimage)] : [])).filter(isView);
  const others = pages
    .flatMap((p) => (p.images ?? []).map((image) => fileName(image.title)))
    .filter((file) => isView(file) && !OLD_YEAR.test(file) &&
      (words?.test(file) || names.some((n) => normalizeName(file).includes(n))));

  const files = [...new Set([...leads, ...others])];
  if (!words) return files;
  return [...files.filter((f) => words.test(f)), ...files.filter((f) => !words.test(f))];
}

const plainText = (html: string): string =>
  html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

type Photo = Required<Pick<PlaceInfo, 'imageUrl' | 'imageCredit' | 'imageLink'>>;

const COMMONS = 'https://commons.wikimedia.org/w/api.php';

/** Solo fotos horizontales y con tamaño suficiente. */
function readPhotos(data: CommonsResponse): Map<string, Photo> {
  const photos = new Map<string, Photo>();
  for (const page of data.query?.pages ?? []) {
    const info = page.imageinfo?.[0];
    const ratio = info ? info.width / info.height : 0;
    if (!info?.thumburl || info.width < 500 || ratio < 1.1 || ratio > 3) continue;
    const artist = plainText(info.extmetadata?.Artist?.value ?? '').replace(/^No machine-readable author.*/i, '');
    const author = artist.slice(0, 40) || 'Wikimedia Commons';
    const license = plainText(info.extmetadata?.LicenseShortName?.value ?? '');
    photos.set(fileName(page.title), {
      imageUrl: info.thumburl.split('?')[0],
      imageCredit: [author, license].filter(Boolean).join(' · '),
      imageLink: info.descriptionurl,
    });
  }
  return photos;
}

async function fetchPhotos(files: string[]): Promise<Map<string, Photo>> {
  if (!files.length) return new Map();
  return readPhotos(await fetchOpenData<CommonsResponse>(
    COMMONS,
    {
      action: 'query', format: 'json', formatversion: '2',
      titles: files.slice(0, 50).map((file) => `File:${file}`).join('|'),
      prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '500',
      iiextmetadatafilter: 'Artist|LicenseShortName',
    },
    TIMEOUT_MS
  ));
}

/** Fotos de la actividad en la categoría del lugar: suele llamarse como el artículo en inglés. */
async function activityFiles(category: string, name: string, words: RegExp): Promise<string[]> {
  const data = await fetchOpenData<CommonsResponse>(
    COMMONS,
    {
      action: 'query', format: 'json', formatversion: '2', list: 'categorymembers',
      cmtitle: `Category:${category}`, cmtype: 'file', cmlimit: '500',
    },
    TIMEOUT_MS
  );
  const files = (data.query?.categorymembers ?? [])
    .map(({ title }) => fileName(title))
    .filter((file) => isView(file) && !OLD_YEAR.test(file) && words.test(file));
  const named = (file: string) => normalizeName(file).includes(normalizeName(name));
  return [...files.filter(named), ...files.filter((file) => !named(file))].slice(0, PHOTOS_PER_PLACE);
}

// ── API pública ───────────────────────────────────────────────────────────────

export interface PlaceLookup {
  found: Map<string, PlaceInfo>;
  /** Nombres sin nada parecido en Wikipedia: seguramente no existen. Un fallo de red no cuenta. */
  unknown: Set<string>;
}

/**
 * Busca en Wikipedia la foto y la ubicación de cada destino, sea cual sea.
 * Rellena `result` a medida que avanza, para aprovechar lo que haya si se acaba el tiempo.
 */
export async function lookupPlaces(
  places: { name: string; country: string }[],
  activity: string | null,
  result: PlaceLookup = { found: new Map(), unknown: new Set() }
): Promise<PlaceLookup> {
  const { found, unknown } = result;
  if (!places.length) return result;

  // "Granada (Nicaragua)" antes que "Granada": distingue lugares con el mismo nombre.
  const fullNames = ({ name, country }: { name: string; country: string }) =>
    country ? [`${name} (${country})`, name] : [name];
  const variants = (place: { name: string; country: string }) =>
    [...new Set([...fullNames(place), coreName(place.name)])];
  const spanish = await fetchPages('es', [...new Set(places.flatMap(variants))]);
  const pageOf = new Map<string, WikiPage>();
  for (const place of places) {
    const page = variants(place).map((title) => spanish.get(title)).find(isPlace);
    if (page) pageOf.set(place.name, page);
  }

  // Algunos lugares pequeños solo tienen artículo en inglés.
  let pending = places.filter((place) => !pageOf.has(place.name));
  const named = new Set(pending.filter((p) => fullNames(p).some((t) => exists(spanish.get(t)))).map((p) => p.name));
  if (pending.length) {
    const direct = await fetchPages('en', [...new Set(pending.flatMap(({ name }) => [name, coreName(name)]))]);
    pending = pending.filter(({ name }) => {
      const page = [name, coreName(name)].map((title) => direct.get(title)).find(isPlace);
      if (exists(direct.get(name))) named.add(name);
      if (!page) return true;
      pageOf.set(name, page);
      return false;
    });
  }
  const search = async ({ name, country }: { name: string; country: string }) => {
    try {
      // El país está en español: en la versión inglesa se busca solo el nombre.
      for (const [lang, extra] of [['es', country], ['en', '']] as const) {
        const { title, related } = await searchTitle(lang, name, extra);
        if (related) named.add(name);
        const page = title && (await fetchPages(lang, [title])).get(title);
        if (page) {
          pageOf.set(name, page);
          return;
        }
      }
      if (!named.has(name)) unknown.add(name);
    } catch (err) {
      logError(err);
    }
  };
  for (let i = 0; i < pending.length; i += MAX_PARALLEL) {
    await Promise.all(pending.slice(i, i + MAX_PARALLEL).map(search));
  }
  pageOf.forEach((page, name) => {
    const { lat, lon } = page.coordinates![0];
    found.set(name, { imageUrl: '', coordinates: { lat, lon } });
  });

  // La versión en inglés suele tener más fotos.
  try {
    const englishTitle = (page: WikiPage) => page.langlinks?.[0]?.title;
    const titles = [...pageOf.values()].flatMap((page) => englishTitle(page) ?? []);
    const english = titles.length ? await fetchPages('en', [...new Set(titles)]) : new Map<string, WikiPage>();
    const [, words, useCategory] = wordsFor(activity) ?? [];
    const ranked = new Map([...pageOf].map(([name, page]) => {
      const other = english.get(englishTitle(page) ?? '');
      return [name, rankPhotos(name, other ? [other, page] : [page], activity).slice(0, PHOTOS_PER_PLACE)];
    }));

    // Si el artículo no muestra la actividad, se busca en la categoría del lugar.
    const plain = [...pageOf].filter(([name]) => useCategory && !words?.test(ranked.get(name)![0] ?? ''));
    for (let i = 0; i < plain.length; i += MAX_PARALLEL) {
      await Promise.all(plain.slice(i, i + MAX_PARALLEL).map(async ([name, page]) => {
        try {
          const extra = await activityFiles(englishTitle(page) ?? page.title, name, words!);
          ranked.set(name, [...extra, ...ranked.get(name)!]);
        } catch (err) {
          logError(err);
        }
      }));
    }

    const photos = await fetchPhotos([...new Set([...ranked.values()].flat())]);
    const used = new Set<string>();
    ranked.forEach((files, name) => {
      const file = files.find((f) => photos.has(f) && !used.has(f));
      if (!file) return;
      used.add(file);
      found.set(name, { ...found.get(name)!, ...photos.get(file)! });
    });
  } catch (err) {
    logError(err);
  }
  return result;
}

/** Tope para todas las consultas juntas: la respuesta del chat no espera más por una foto. */
const LOOKUP_BUDGET_MS = 9000;

/** Completa los destinos que aún no tienen foto. Sin red siguen igual, y se intenta en el próximo mensaje. */
export async function enrichDestinations(
  destinations: Destination[],
  activity: string | null
): Promise<{ complete: (destination: Destination) => Destination; unknown: Set<string> }> {
  const pending = new Map(
    destinations.filter((d) => !d.imageUrl).map((d) => [d.name, { name: d.name, country: d.country }])
  );
  const result: PlaceLookup = { found: new Map(), unknown: new Set() };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      lookupPlaces([...pending.values()], activity, result),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('sin respuesta a tiempo')), LOOKUP_BUDGET_MS);
      }),
    ]);
  } catch (err) {
    console.error('[SAFAGO] Wikipedia:', err instanceof Error ? err.message : err);
  } finally {
    clearTimeout(timer);
  }
  // Copia: la búsqueda puede seguir en segundo plano después del tope.
  const found = new Map(result.found);
  return {
    complete: (destination) => ({ ...destination, ...found.get(destination.name) }),
    unknown: new Set(result.unknown),
  };
}

export function distanceKm(a: Coordinates, b: Coordinates): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
