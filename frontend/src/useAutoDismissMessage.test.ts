// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoDismissMessage } from './useAutoDismissMessage';

describe('useAutoDismissMessage', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps a confirmation visible for three seconds', () => {
    const { result } = renderHook(() => {
      const [message, setMessage] = useState('');
      useAutoDismissMessage(message, setMessage);
      return [message, setMessage] as const;
    });
    act(() => result.current[1]('File uploaded successfully.'));
    act(() => vi.advanceTimersByTime(2_999));
    expect(result.current[0]).toBe('File uploaded successfully.');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current[0]).toBe('');
  });

  it('restarts the timer when a different message appears', () => {
    const { result, unmount } = renderHook(() => {
      const [message, setMessage] = useState('');
      useAutoDismissMessage(message, setMessage);
      return [message, setMessage] as const;
    });
    act(() => result.current[1]('First'));
    act(() => vi.advanceTimersByTime(2_000));
    act(() => result.current[1]('Second'));
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current[0]).toBe('Second');
    act(() => vi.advanceTimersByTime(2_000));
    expect(result.current[0]).toBe('');
    unmount();
  });
});
