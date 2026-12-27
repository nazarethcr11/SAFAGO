import { useEffect, useRef } from 'react';
import { Message } from '@/types';

export function useAutoScroll(messages: Message[]) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Una ficha es larga: se muestra desde el principio, no desde el final.
    const showFromStart = Boolean(messages[messages.length - 1]?.details);
    const target = showFromStart ? bottomRef.current?.previousElementSibling : bottomRef.current;
    target?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  return bottomRef;
}
