import { CalendarDays, Check, Minus, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { chooseMessage } from '@/lib/destinationMessages';
import { cn } from '@/lib/utils';
import type { DestinationDetails } from '@/types';

interface DestinationDetailsCardProps {
  details: DestinationDetails;
  onSend?: (message: string) => void;
  disabled?: boolean;
}

export function DestinationDetailsCard({ details, onSend, disabled }: DestinationDetailsCardProps) {
  return (
    <section
      aria-label={`Información de ${details.name}`}
      className="glass rounded-2xl border border-surface-700/50 p-5 w-full max-w-xl text-sm text-surface-300"
    >
      <h4 className="text-white font-semibold text-base mb-4">
        {details.name}
        {details.country && <span className="text-surface-400 font-normal">, {details.country}</span>}
      </h4>

      <div className="grid gap-4 sm:grid-cols-2 mb-4">
        <div>
          <h5 className="text-surface-100 font-medium mb-2">A favor</h5>
          <ul className="flex flex-col gap-1.5">
            {details.pros.map((pro) => (
              <li key={pro} className="flex gap-2">
                <Check className="w-4 h-4 mt-0.5 flex-shrink-0 text-emerald-400" aria-hidden="true" />
                {pro}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h5 className="text-surface-100 font-medium mb-2">En contra</h5>
          <ul className="flex flex-col gap-1.5">
            {details.cons.map((con) => (
              <li key={con} className="flex gap-2">
                <Minus className="w-4 h-4 mt-0.5 flex-shrink-0 text-amber-400" aria-hidden="true" />
                {con}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <h5 className="flex items-center gap-2 text-surface-100 font-medium mb-1.5">
        <CalendarDays className="w-4 h-4 text-brand-400" aria-hidden="true" />
        Cuándo ir
      </h5>
      <p>{details.bestMonths}</p>
      {details.avoidMonths && <p className="mt-1 text-surface-400">Menos recomendable: {details.avoidMonths}</p>}

      <h5 className="flex items-center gap-2 text-surface-100 font-medium mt-4 mb-1.5">
        <Wallet className="w-4 h-4 text-brand-400" aria-hidden="true" />
        Costos aproximados por persona
      </h5>
      <dl className="divide-y divide-surface-700/50">
        {details.costs.map(({ item, range }) => (
          <div key={item} className="flex justify-between gap-4 py-1.5">
            <dt>{item}</dt>
            <dd className={cn('text-surface-100 font-medium text-right', range.length <= 20 && 'whitespace-nowrap')}>
              {range}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-surface-400">
        Estimación de la IA, sin vuelos. Los precios de los vuelos se buscan en tiempo real.
      </p>

      {onSend && (
        <Button
          size="sm"
          className="mt-4 w-full"
          disabled={disabled}
          onClick={() => onSend(chooseMessage(details.name))}
        >
          Elegir {details.name}
        </Button>
      )}
    </section>
  );
}
