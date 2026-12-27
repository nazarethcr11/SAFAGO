import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DestinationCard } from '@/components/chat/DestinationCard';
import type { Destination } from '@/types';

const mockDestination: Destination = {
  id: 'bali',
  name: 'Bali',
  country: 'Indonesia',
  climate: 'tropical',
  estimatedPrice: 1200,
  currency: 'USD',
  tags: ['playa', 'yoga', 'surf'],
  imageUrl: 'https://upload.wikimedia.org/bali.jpg',
  description: 'Isla paradisíaca con templos y playas de ensueño.',
};

describe('DestinationCard — botón TripAdvisor', () => {
  it('muestra el botón "Ver reseñas"', () => {
    render(<DestinationCard destination={mockDestination} />);
    expect(screen.getByText(/ver reseñas/i)).toBeInTheDocument();
  });

  it('el botón es un enlace que apunta a TripAdvisor', () => {
    render(<DestinationCard destination={mockDestination} />);
    const link = screen.getByRole('link', { name: /ver reseñas/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('tripadvisor.com'));
  });

  it('la URL incluye el nombre del destino', () => {
    render(<DestinationCard destination={mockDestination} />);
    const link = screen.getByRole('link', { name: /ver reseñas/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('Bali'));
  });

  it('abre en pestaña nueva (target="_blank")', () => {
    render(<DestinationCard destination={mockDestination} />);
    const link = screen.getByRole('link', { name: /ver reseñas/i });
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('tiene rel="noopener noreferrer" por seguridad', () => {
    render(<DestinationCard destination={mockDestination} />);
    const link = screen.getByRole('link', { name: /ver reseñas/i });
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('muestra el nombre y país del destino', () => {
    render(<DestinationCard destination={mockDestination} />);
    expect(screen.getByText('Bali')).toBeInTheDocument();
    expect(screen.getByText('Indonesia')).toBeInTheDocument();
  });

  it('muestra hasta 3 tags', () => {
    render(<DestinationCard destination={mockDestination} />);
    expect(screen.getByText('playa')).toBeInTheDocument();
    expect(screen.getByText('yoga')).toBeInTheDocument();
    expect(screen.getByText('surf')).toBeInTheDocument();
  });
});

describe('DestinationCard — botones del chat', () => {
  it('envían el mensaje con el nombre del destino', () => {
    const onSend = vi.fn();
    render(<DestinationCard destination={mockDestination} onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: /más información de bali/i }));
    fireEvent.click(screen.getByRole('button', { name: /elegir destino: bali/i }));
    expect(onSend.mock.calls).toEqual([['Ver más información de Bali'], ['Elijo Bali']]);
  });

  it('se desactivan mientras se espera una respuesta', () => {
    render(<DestinationCard destination={mockDestination} onSend={vi.fn()} disabled />);
    screen.getAllByRole('button').forEach((button) => expect(button).toBeDisabled());
  });

  it('junto a los vuelos ya no ofrece elegir', () => {
    render(<DestinationCard destination={mockDestination} onSend={vi.fn()} chosen />);
    expect(screen.queryByRole('button', { name: /elegir/i })).toBeNull();
  });
});

describe('DestinationCard — foto y precio', () => {
  it('muestra la foto con su autor y licencia', () => {
    render(<DestinationCard destination={{ ...mockDestination, imageCredit: 'Ana · CC BY-SA 4.0', imageLink: 'https://commons.wikimedia.org/bali' }} />);
    expect(screen.getByAltText('Bali')).toHaveAttribute('src', mockDestination.imageUrl);
    expect(screen.getByRole('link', { name: /foto de bali/i })).toHaveAttribute('href', 'https://commons.wikimedia.org/bali');
  });

  it('sin foto, o si no carga, no muestra la de otro lugar', () => {
    const { rerender } = render(<DestinationCard destination={{ ...mockDestination, imageUrl: '' }} />);
    expect(screen.queryByRole('img')).toBeNull();
    rerender(<DestinationCard destination={mockDestination} />);
    fireEvent.error(screen.getByAltText('Bali'));
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('el precio aparece como aproximado, y solo si existe', () => {
    const { rerender } = render(<DestinationCard destination={mockDestination} />);
    expect(screen.getByText(/≈/)).toBeInTheDocument();
    rerender(<DestinationCard destination={{ ...mockDestination, estimatedPrice: 0 }} />);
    expect(screen.queryByText(/≈/)).toBeNull();
  });
});
