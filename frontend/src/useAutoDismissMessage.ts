import { useEffect, type Dispatch, type SetStateAction } from 'react';

/** Dismiss a confirmation message after three seconds. */
export function useAutoDismissMessage(message: string, setMessage: Dispatch<SetStateAction<string>>) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 3_000);
    return () => window.clearTimeout(timer);
  }, [message, setMessage]);
}
