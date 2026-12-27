/** Consultas a Wikimedia (Wikipedia, Commons y Wikidata): gratuitas y sin clave. */
const ONE_WEEK = 60 * 60 * 24 * 7;

/**
 * Wikimedia permite 10 consultas por minuto a las apps anónimas y 200 a las que se
 * identifican con una dirección de contacto. Se configura con APP_URL.
 */
function userAgent(): string {
  const url = process.env.APP_URL;
  return url ? `travel-assistant/1.0 (${url})` : 'travel-assistant/1.0';
}

async function request<T>(url: string, timeoutMs: number, cache: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent(), Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    ...cache,
  });
  if (!res.ok) throw new Error(`${new URL(url).hostname}: ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchOpenData<T extends object>(
  url: string,
  params: Record<string, string>,
  timeoutMs: number
): Promise<T> {
  type Reply = T & { error?: { code?: string } };
  const fullUrl = `${url}?${new URLSearchParams(params)}`;
  let data = await request<Reply>(fullUrl, timeoutMs, { next: { revalidate: ONE_WEEK } });
  // Wikimedia avisa de "ocupado" con un 200, que quedaría guardado: se repite sin caché.
  if (data.error) data = await request<Reply>(fullUrl, timeoutMs, { cache: 'no-store' });
  if (data.error) throw new Error(`${new URL(url).hostname}: ${data.error.code}`);
  return data;
}
