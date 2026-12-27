import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locateAirport, nearbyAirports } from '@/lib/ai/airports';
import { fetchOpenData } from '@/lib/ai/openData';
import { distanceKm, enrichDestinations, lookupPlaces } from '@/lib/ai/places';
import type { Destination } from '@/types';

const OPPDAL = { lat: 62.59, lon: 9.69 };
const fetchMock = vi.fn();
const json = (body: unknown) => ({ ok: true, json: async () => body });

const page = (title: string, extra: object = {}) => ({
  title, coordinates: [OPPDAL], ...extra,
});
const photo = (title: string, width = 1600, height = 900) => ({
  title: `File:${title}`,
  imageinfo: [{
    width, height, thumburl: `https://upload.wikimedia.org/${title}`,
    descriptionurl: `https://commons.wikimedia.org/${title}`,
    extmetadata: { Artist: { value: '<a href="x">Ana</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } },
  }],
});

/** Responde según el servicio y el tipo de consulta. */
function serve(routes: { es?: object[]; en?: object[]; category?: string[]; photos?: object[] }) {
  fetchMock.mockImplementation(async (input: string) => {
    const url = new URL(input);
    if (url.hostname.startsWith('commons')) {
      return url.searchParams.has('cmtitle')
        ? json({ query: { categorymembers: (routes.category ?? []).map((title) => ({ title: `File:${title}` })) } })
        : json({ query: { pages: routes.photos ?? [] } });
    }
    return json({ query: { pages: (url.hostname.startsWith('es') ? routes.es : routes.en) ?? [] } });
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('lookupPlaces', () => {
  const oppdal = [{ name: 'Oppdal', country: 'Noruega' }];

  it('devuelve foto, autor, licencia y ubicación', async () => {
    serve({ es: [page('Oppdal', { pageimage: 'Oppdal_view.jpg' })], photos: [photo('Oppdal view.jpg')] });
    expect((await lookupPlaces(oppdal, null)).found.get('Oppdal')).toEqual({
      imageUrl: 'https://upload.wikimedia.org/Oppdal view.jpg',
      imageCredit: 'Ana · CC BY-SA 4.0',
      imageLink: 'https://commons.wikimedia.org/Oppdal view.jpg',
      coordinates: OPPDAL,
    });
  });

  it('descarta mapas, escudos y fotos verticales', async () => {
    serve({
      es: [page('Oppdal', { pageimage: 'Oppdal_map.jpg', images: [{ title: 'Archivo:Oppdal coat.jpg' }, { title: 'Archivo:Oppdal tower.jpg' }, { title: 'Archivo:Oppdal lake.jpg' }] })],
      photos: [photo('Oppdal map.jpg'), photo('Oppdal coat.jpg'), photo('Oppdal tower.jpg', 900, 1600), photo('Oppdal lake.jpg')],
    });
    expect((await lookupPlaces(oppdal, null)).found.get('Oppdal')?.imageUrl).toContain('Oppdal lake.jpg');
  });

  it('para esquiar prefiere una foto de nieve', async () => {
    serve({
      es: [page('Oppdal', { pageimage: 'Oppdal_view.jpg' })],
      category: ['Oppdal skifer.jpg', 'Oppdal ski slope.jpg'],
      photos: [photo('Oppdal view.jpg'), photo('Oppdal ski slope.jpg'), photo('Oppdal skifer.jpg')],
    });
    expect((await lookupPlaces(oppdal, 'skiing')).found.get('Oppdal')?.imageUrl).toContain('Oppdal ski slope.jpg');
  });

  it('si no se puede leer la categoría, queda la del artículo', async () => {
    serve({ es: [page('Oppdal', { pageimage: 'Oppdal_view.jpg' })], photos: [photo('Oppdal view.jpg')] });
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init: unknown) =>
      url.includes('cmtitle') ? json({ error: { code: 'too-busy' } }) : normal(url, init));
    expect((await lookupPlaces(oppdal, 'skiing')).found.get('Oppdal')?.imageUrl).toContain('Oppdal view.jpg');
  });

  it('no repite la misma foto en dos destinos', async () => {
    serve({
      es: [page('Oppdal', { pageimage: 'Slope.jpg' }), page('Geilo', { pageimage: 'Slope.jpg' })],
      photos: [photo('Slope.jpg')],
    });
    const { found: places } = await lookupPlaces([...oppdal, { name: 'Geilo', country: 'Noruega' }], null);
    expect([...places.values()].filter((p) => p.imageUrl)).toHaveLength(1);
  });

  it('reconoce "Isla de Barbados" como Barbados', async () => {
    serve({ es: [page('Barbados', { pageimage: 'Barbados.jpg' })], photos: [photo('Barbados.jpg')] });
    const { found } = await lookupPlaces([{ name: 'Isla de Barbados', country: 'Barbados' }], null);
    expect(found.get('Isla de Barbados')?.imageUrl).toContain('Barbados.jpg');
  });

  it('encuentra títulos que solo cambian en palabras genéricas, no otros parecidos', async () => {
    serve({ es: [page('Museo Tayrona'), page('Parque nacional natural Tayrona', { pageimage: 'Tayrona.jpg' })], photos: [photo('Tayrona.jpg')] });
    const { found, unknown } = await lookupPlaces(
      [{ name: 'Parque Nacional Tayrona', country: 'Colombia' }, { name: 'Parque Nacional Cahuachi', country: 'Perú' }], null);
    expect(found.get('Parque Nacional Tayrona')?.imageUrl).toContain('Tayrona.jpg');
    expect([...unknown]).toEqual(['Parque Nacional Cahuachi']);
  });

  it('no descarta un lugar si Wikipedia tiene algo parecido', async () => {
    serve({ es: [page('Laponia (Finlandia)')] });
    expect((await lookupPlaces([{ name: 'Laponia Finlandesa', country: 'Finlandia' }], null)).unknown.size).toBe(0);
  });

  it('no da por inventado un lugar con artículo sin coordenadas', async () => {
    serve({ es: [{ title: 'Gran Barrera de Coral' }] });
    expect((await lookupPlaces([{ name: 'Gran Barrera de Coral', country: 'Australia' }], null)).unknown.size).toBe(0);
  });

  it('distingue lugares con el mismo nombre por el país', async () => {
    serve({
      es: [page('Granada', { pageimage: 'Alhambra.jpg' }), page('Granada (Nicaragua)', { pageimage: 'Catedral.jpg' })],
      photos: [photo('Alhambra.jpg'), photo('Catedral.jpg')],
    });
    const { found: places } = await lookupPlaces([{ name: 'Granada', country: 'Nicaragua' }], null);
    expect(places.get('Granada')?.imageUrl).toContain('Catedral.jpg');
  });
});

describe('fetchOpenData', () => {
  it('si Wikimedia responde "ocupado", repite una vez sin caché', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: 'too-busy' } }))
      .mockResolvedValueOnce(json({ query: 'ok' }));
    expect(await fetchOpenData('https://commons.wikimedia.org/w/api.php', {}, 1000)).toEqual({ query: 'ok' });
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ cache: 'no-store' });
  });
});

describe('enrichDestinations', () => {
  const card: Destination = {
    id: 'o', name: 'Oppdal', country: 'Noruega', climate: '', estimatedPrice: 0,
    currency: 'USD', tags: [], imageUrl: '', description: '',
  };

  it('sin red, la tarjeta sigue igual y sin foto', async () => {
    fetchMock.mockRejectedValue(new Error('sin red'));
    expect((await enrichDestinations([card], null)).complete(card)).toEqual(card);
  });

  it('un fallo de red no convierte un destino en inventado', async () => {
    fetchMock.mockRejectedValue(new Error('sin red'));
    expect((await enrichDestinations([card], null)).unknown.size).toBe(0);
  });

  it('no vuelve a buscar lo que ya se encontró', async () => {
    const known = { ...card, coordinates: OPPDAL, imageUrl: 'https://upload.wikimedia.org/a.jpg' };
    expect((await enrichDestinations([known], null)).complete(known)).toEqual(known);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('aeropuertos', () => {
  const row = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]));
  const rows = (...bindings: object[]) => json({ results: { bindings } });

  it('rechaza un código que existe pero queda en otro continente (ODD, Australia)', async () => {
    fetchMock.mockResolvedValue(rows(row({ loc: 'Point(135.44 -27.56)', en: 'Oodnadatta Airport' })));
    expect(await locateAirport('ODD', OPPDAL)).toBeNull();
  });

  it('acepta uno cercano e indica la distancia', async () => {
    fetchMock.mockResolvedValue(rows(row({ loc: 'Point(10.92 63.46)', es: 'Trondheim-Værnes' })));
    const airport = await locateAirport('TRD', OPPDAL);
    expect(airport).toMatchObject({ iata: 'TRD', name: 'Trondheim-Værnes' });
    expect(airport?.distanceKm).toBeGreaterThan(100);
    expect(airport?.distanceKm).toBeLessThan(130);
  });

  it('no consulta con un código mal formado', async () => {
    expect(await locateAirport('OD"', OPPDAL)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ordena por tamaño y cercanía, y quita los excluidos y los que casi no tienen vuelos', async () => {
    fetchMock.mockResolvedValue(rows(
      row({ iata: 'MOL', dist: '121', pax: '400000', country: 'Noruega', nameEs: 'Molde' }),
      row({ iata: 'TRD', dist: '119', pax: '4000000', country: 'Noruega', nameEs: 'Trondheim' }),
      row({ iata: 'ODD', dist: '10', pax: '9000000', country: 'Noruega' }),
      row({ iata: 'RRS', dist: '80', pax: '20000', country: 'Noruega' }),
      row({ iata: 'OSD', dist: '119', pax: '5000000', country: 'Suecia', nameEs: 'Otro país' }),
    ));
    expect((await nearbyAirports(OPPDAL, 'Noruega', ['ODD'])).map((a) => a.iata)).toEqual(['TRD', 'OSD', 'MOL']);
  });

  it('mide distancias reales (Lima–Cusco, unos 580 km)', () => {
    expect(distanceKm({ lat: -12.05, lon: -77.04 }, { lat: -13.53, lon: -71.97 })).toBeCloseTo(575, -1.5);
  });
});
