![Página de inicio de SAFAGO](docs/images/inicio.jpg)

# SAFAGO

Asistente de viajes con IA. Le cuentas qué te apetece, te recomienda destinos y busca vuelos reales, todo en una conversación.

**[Probar SAFAGO](https://safago-lilac.vercel.app)** · [Demo](#demo) · [Cómo funciona](#cómo-funciona) · [Decisiones técnicas](#decisiones-técnicas) · [Ejecutar el proyecto](#ejecutar-el-proyecto)

## Demo

![Conversación en SAFAGO: esquiar en Noruega, comparar un destino, elegirlo y ver vuelos desde Lima](docs/images/demo.gif)

La conversación y los vuelos son reales; la espera entre mensajes está acortada. Los precios son los del día de la grabación.

## Qué puede hacer

| Recomendar destinos | Ver pros, contras, meses y costos | Buscar vuelos |
| --- | --- | --- |
| ![Tarjetas con destinos de ski en Noruega](docs/images/destinos.jpg) | ![Ficha de Hemsedal con puntos a favor, en contra y mejores meses](docs/images/ficha.jpg) | ![Vuelos de Lima a Oslo con escalas y precio](docs/images/vuelos.jpg) |

- Entiende el tipo de viaje, la región, el clima y el presupuesto a partir de mensajes normales.
- Recuerda lo que ya dijiste y no mezcla regiones: si pides Asia, no propone Europa.
- Muestra vuelos de Google Flights con escalas, duración, aerolínea y un enlace para revisarlos.
- Muestra una ficha de cada destino con puntos a favor y en contra, mejores meses y costos estimados por la IA.
- Permite elegir un destino desde su tarjeta, sin escribir el nombre.
- Busca una foto real de cada destino, con su autor y licencia.
- Enlaza las reseñas de cada destino en Tripadvisor.

No vende pasajes ni pide registro.

## Cómo funciona

```mermaid
sequenceDiagram
    actor Viajero
    participant Chat as Chat (React)
    participant API as API (Next.js)
    participant IA as GPT-4o mini
    participant Wiki as Wikipedia y Wikidata
    participant Vuelos as Google Flights (SerpAPI)

    Viajero->>Chat: Escribe un mensaje
    Chat->>API: Mensaje y estado de la conversación
    API->>IA: Instrucciones, historial y preferencias
    IA-->>API: Respuesta en JSON
    API->>Wiki: Busca foto y ubicación de cada destino
    Wiki-->>API: Foto, autor, licencia y coordenadas
    opt Hay origen, destino y fechas
        API->>Wiki: Comprueba el aeropuerto
        API->>Vuelos: Busca vuelos
        Vuelos-->>API: Opciones y precios
    end
    API-->>Chat: Texto, destinos o vuelos
```

La conversación avanza por fases: descubrir gustos, afinar, elegir destino, fijar fechas y buscar vuelos. El navegador guarda el estado mientras la página está abierta; el servidor no guarda conversaciones.

## Decisiones técnicas

- **El código comprueba lo que dice la IA.** El modelo propone y el servidor valida. Así se evitan errores como buscar fechas que ya pasaron o usar códigos de aeropuerto inventados.
- **Sin listas de destinos.** La app no guarda destinos, fotos ni aeropuertos: todo se consulta en el momento, así que funciona igual con París que con un pueblo de Noruega.
- **Aeropuertos comprobados.** Para Oppdal (Noruega), el modelo propuso un código que es de Australia. Ahora Wikidata confirma que el aeropuerto está cerca; si no lo está, la app busca los cercanos con más pasajeros, el modelo elige uno y el chat indica la distancia.
- **Fotos del lugar correcto.** Salen del artículo de Wikipedia de cada destino. Si no hay ninguna adecuada, la tarjeta muestra un dibujo neutro, nunca la foto de otro lugar.
- **Lugares que existen.** El modelo a veces inventa destinos. Si Wikipedia no tiene nada parecido, la tarjeta no se muestra.
- **Errores claros.** Si la IA o el buscador fallan, el chat lo dice. No hay respuestas de ejemplo.
- **Claves en el servidor.** El navegador solo habla con `/api/chat`; las claves de OpenAI y SerpAPI no salen de ahí.

La primera versión usaba un flujo de n8n con Gemini. Ahora todo corre en Next.js, con menos servicios que mantener y pruebas automáticas. El flujo antiguo se conserva en [`docs/n8n-archive`](docs/n8n-archive).

## Tecnologías

| Área | Herramientas |
|---|---|
| Web | Next.js 16 (App Router), React 18, TypeScript |
| Interfaz | Tailwind CSS, Framer Motion, Zustand |
| IA | OpenAI GPT-4o mini con respuestas en JSON |
| Vuelos | Google Flights a través de SerpAPI |
| Fotos y ubicaciones | Wikipedia, Wikimedia Commons y Wikidata |
| Pruebas | Vitest y Testing Library |
| Publicación | Vercel |

## Ejecutar el proyecto

Necesitas Node.js 20.9 o posterior.

```bash
git clone https://github.com/nazarethcr11/SAFAGO.git
cd SAFAGO
npm install
cp .env.local.example .env.local
npm run dev
```

Completa `.env.local` antes de abrir [http://localhost:3000](http://localhost:3000):

| Variable | Para qué sirve |
|---|---|
| `OPENAI_API_KEY` | Conversación y recomendaciones |
| `SERPAPI_KEY` | Búsqueda de vuelos |
| `APP_URL` | Opcional. Dirección pública de la app; sube el límite de Wikimedia de 10 a 200 consultas por minuto |

En Vercel, añade las mismas variables en **Settings → Environment Variables**. OpenAI y SerpAPI tienen límite de uso o costo; Wikimedia es gratis y no necesita clave.

## Pruebas

```bash
npm test
npm run type-check
```

Hay más de 140 pruebas. Cubren las instrucciones del modelo, la lectura de sus respuestas, las fechas, las fotos, los aeropuertos, los vuelos y las tarjetas. Usan respuestas simuladas, así que no gastan saldo.

## Estructura

```text
app/
├── page.tsx              Página de inicio
├── chat/                 Chat
└── api/chat/             Punto de entrada del servidor
components/
├── landing/              Secciones de la página de inicio
└── chat/                 Mensajes, fichas y tarjetas de destinos y vuelos
lib/ai/
├── pipeline.ts           Pasos de cada respuesta
├── systemPrompt.ts       Instrucciones para el modelo
├── parseAiResponse.ts    Lectura de la respuesta y estado
├── hardConstraintFilter.ts  Filtro por región
├── places.ts             Foto y ubicación de cada destino
├── airports.ts           Aeropuertos reales cerca del destino
├── flightPlanner.ts      Fechas, aeropuerto y segundo intento
└── flightSearch.ts       Consulta a SerpAPI
```

## Limitaciones

- La venta de pasajes abre unos 11 meses antes; para fechas posteriores, el chat pide otras.
- Los precios pueden cambiar entre la búsqueda y la compra.
- Los precios de las tarjetas (≈) y los costos de la ficha son estimaciones de la IA; los de los vuelos son reales.
- Algunos destinos pequeños no tienen foto, o solo la tienen en otra época del año.
- La IA puede equivocarse al describir un destino. Conviene confirmar la información antes de reservar.

## Equipo

Proyecto desarrollado en equipo por [nazarethcr11](https://github.com/nazarethcr11) y [gabo52](https://github.com/gabo52).
