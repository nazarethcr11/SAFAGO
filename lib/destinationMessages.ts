/** Mensajes que envían los botones de las tarjetas. El servidor reconoce el primero. */
export const infoMessage = (name: string) => `Ver más información de ${name}`;
export const chooseMessage = (name: string) => `Elijo ${name}`;

const INFO_REQUEST =
  /^(?:ver|dame|quiero|muéstrame|muestrame)?\s*m[aá]s\s+info(?:rmaci[oó]n)?\s+(?:de|del|sobre)\s+(.{2,80}?)[\s.!?]*$/i;

/** Nombre del destino si el mensaje pide su ficha; si no, null. */
export function parseInfoRequest(message: string): string | null {
  return INFO_REQUEST.exec(message.trim())?.[1] ?? null;
}
