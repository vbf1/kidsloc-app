import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, act } from '@testing-library/react';
import { useState } from 'react';
import { useCompanyRealtimeRefresh } from '../lib/use-company-realtime';

function RealtimeProbe({ companyId = 'company-a' }: { companyId?: string }) {
  const [count, setCount] = useState(0);
  useCompanyRealtimeRefresh(companyId, ['rental_preparation_items', 'delivery_runs'], () => {
    setCount((value) => value + 1);
  });
  return <output>{count}</output>;
}

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('company realtime refresh', () => {
  it('refreshes only for subscribed tables belonging to the active company', () => {
    render(<RealtimeProbe />);

    act(() => {
      window.dispatchEvent(new CustomEvent('kidsloc:company-data-changed', {
        detail: { companyId: 'company-b', table: 'rental_preparation_items' },
      }));
      window.dispatchEvent(new CustomEvent('kidsloc:company-data-changed', {
        detail: { companyId: 'company-a', table: 'financial_transactions' },
      }));
    });
    expect(screen.getByText('0')).toBeTruthy();
  });

  it('coalesces matching table events into one refresh', () => {
    vi.useFakeTimers();
    render(<RealtimeProbe />);

    act(() => {
      window.dispatchEvent(new CustomEvent('kidsloc:company-data-changed', {
        detail: { companyId: 'company-a', table: 'rental_preparation_items' },
      }));
      window.dispatchEvent(new CustomEvent('kidsloc:company-data-changed', {
        detail: { companyId: 'company-a', table: 'delivery_runs' },
      }));
    });
    act(() => { vi.advanceTimersByTime(120); });
    act(() => { vi.advanceTimersByTime(120); });
    expect(screen.getByText('1')).toBeTruthy();
  });

  it('stops listening to the previous company after a company switch', () => {
    vi.useFakeTimers();
    const view = render(<RealtimeProbe companyId="company-a" />);
    view.rerender(<RealtimeProbe companyId="company-b" />);

    act(() => {
      window.dispatchEvent(new CustomEvent('kidsloc:company-data-changed', {
        detail: { companyId: 'company-a', table: 'delivery_runs' },
      }));
    });
    act(() => { vi.advanceTimersByTime(120); });
    expect(screen.getByText('0')).toBeTruthy();

    act(() => {
      window.dispatchEvent(new CustomEvent('kidsloc:company-data-changed', {
        detail: { companyId: 'company-b', table: 'delivery_runs' },
      }));
    });
    expect(screen.getByText('1')).toBeTruthy();
  });
});
