import { useEffect, type Dispatch, type SetStateAction } from 'react';

/** Dismiss a confirmation message after ten seconds. */
export function useAutoDismissMessage(message: string, setMessage: Dispatch<SetStateAction<string>>) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 10_000);
    return () => window.clearTimeout(timer);
  }, [message, setMessage]);
}
