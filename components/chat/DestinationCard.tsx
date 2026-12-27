'use client';

import Image from 'next/image';
import { useState } from 'react';
import { MapPin, Mountain, Thermometer, ExternalLink } from 'lucide-react';
import { Destination } from '@/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { chooseMessage, infoMessage } from '@/lib/destinationMessages';
import { formatPrice } from '@/utils/formatters';
import { buildTripAdvisorUrl } from '@/lib/tripAdvisorUrls';

interface DestinationCardProps {
  destination: Destination;
  onSend?: (message: string) => void;
  disabled?: boolean;
  /** Ya elegido: se muestra junto a sus vuelos, sin el botón de elegir. */
  chosen?: boolean;
}

export function DestinationCard({ destination, onSend, disabled, chosen }: DestinationCardProps) {
  const [failed, setFailed] = useState(false);
  const hasPhoto = Boolean(destination.imageUrl) && !failed;

  return (
    <div className="group glass rounded-2xl overflow-hidden border border-surface-700/50 hover:border-brand-700/60 transition-all duration-300 hover:shadow-glow-blue w-64 flex-shrink-0 flex flex-col">
      <div className="relative h-36 flex-shrink-0 overflow-hidden">
        {hasPhoto ? (
          <>
            {/* Wikimedia ya entrega la miniatura en el tamaño pedido */}
            <Image
              src={destination.imageUrl}
              alt={destination.name}
              fill
              unoptimized
              className="object-cover group-hover:scale-105 transition-transform duration-500"
              sizes="256px"
              onError={() => setFailed(true)}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-surface-900/80 to-transparent" />
            {destination.imageCredit && (
              <a
                href={destination.imageLink}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Foto de ${destination.name}: ${destination.imageCredit}`}
                className="absolute bottom-1 inset-x-2 truncate text-right text-[10px] text-white/70 hover:text-white"
              >
                {destination.imageCredit}
              </a>
            )}
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-brand-900/60 to-surface-800">
            <Mountain className="w-10 h-10 text-brand-300/50" strokeWidth={1.5} aria-hidden />
          </div>
        )}
      </div>

      <div className="p-4 flex flex-col flex-1">
        <div className="flex items-start justify-between mb-1">
          <h4 className="text-white font-semibold text-base">{destination.name}</h4>
          {destination.estimatedPrice > 0 && (
            <span
              className="text-brand-400 font-bold text-sm whitespace-nowrap"
              title="Vuelo por persona, estimado por la IA"
            >
              ≈ {formatPrice(destination.estimatedPrice, destination.currency)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 mb-3 text-xs text-surface-400">
          <span className="flex items-center gap-1">
            <MapPin className="w-3 h-3" />
            {destination.country}
          </span>
          {destination.climate && (
            <span className="flex items-center gap-1">
              <Thermometer className="w-3 h-3" />
              {destination.climate}
            </span>
          )}
        </div>

        <p className="text-surface-400 text-xs leading-relaxed mb-3 line-clamp-4">
          {destination.description}
        </p>

        <div className="flex flex-wrap gap-1 mb-4">
          {(destination.tags ?? []).slice(0, 3).map((tag) => (
            <Badge key={tag} variant="blue">
              {tag}
            </Badge>
          ))}
        </div>

        <div className="mt-auto flex flex-col gap-2">
          {onSend && !chosen && (
            <Button
              size="sm"
              className="w-full text-xs"
              disabled={disabled}
              onClick={() => onSend(chooseMessage(destination.name))}
              aria-label={`Elegir destino: ${destination.name}`}
            >
              Elegir destino
            </Button>
          )}
          {onSend && (
            <Button
              variant="secondary"
              size="sm"
              className="w-full text-xs"
              disabled={disabled}
              onClick={() => onSend(infoMessage(destination.name))}
              aria-label={`Ver más información de ${destination.name}`}
            >
              Ver más información
            </Button>
          )}
          <a
            href={buildTripAdvisorUrl(destination)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 w-full py-1.5 rounded-xl text-surface-400 hover:text-surface-100 text-xs font-medium transition-colors duration-200"
          >
            Ver reseñas
            <ExternalLink className="w-3 h-3" strokeWidth={2.5} />
          </a>
        </div>
      </div>
    </div>
  );
}
