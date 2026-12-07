import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

const mockRpc = vi.hoisted(() => vi.fn());

vi.mock('../lib/supabase', () => ({
  supabase: { rpc: mockRpc },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/',
}));

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    default: (props: { href: string; children: ReactNode; [key: string]: unknown }) =>
      createElement('a', props, props.children),
  };
});

import { AppNavigation } from '../components/app-navigation';

beforeEach(() => {
  vi.clearAllMocks();
  mockRpc.mockImplementation((name: string) => Promise.resolve(
    name === 'get_company_subscription_status'
      ? { data: { premium_access: false }, error: null }
      : { data: false, error: null },
  ));
});

afterEach(() => cleanup());

function renderNavigation(companyId = 'company-1', role: 'admin' | 'staff' = 'admin') {
  return render(<AppNavigation basePath="" role={role} companyId={companyId} />);
}

describe('AppNavigation Premium visibility', () => {
  it('shows the Premium offer only after confirming the company is not subscribed', async () => {
    renderNavigation();

    expect(await screen.findByRole('link', { name: /Plano Premium/ })).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith('get_company_subscription_status', {
      p_company_id: 'company-1',
    });
  });

  it('shows the Premium logistics route when the subscription is active', async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve(
      name === 'get_company_subscription_status'
        ? { data: { premium_access: true }, error: null }
        : { data: false, error: null },
    ));

    renderNavigation();

    expect(await screen.findByRole('link', { name: /Logística e rotas/ })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /Inteligência gerencial/ })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /Tarefas da equipe/ })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /Comunicação com clientes/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Recuperar orçamentos/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Mensagens programadas/ })).toBeNull();
  });

  it('does not show management intelligence to staff members', async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve(
      name === 'get_company_subscription_status'
        ? { data: { premium_access: true }, error: null }
        : { data: false, error: null },
    ));

    renderNavigation('company-1', 'staff');

    expect(await screen.findByRole('link', { name: /Tarefas da equipe/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Inteligência gerencial/ })).toBeNull();
  });

  it('hides the offer and displays the active status for subscribed companies', async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve(
      name === 'get_company_subscription_status'
        ? { data: { premium_access: true }, error: null }
        : { data: false, error: null },
    ));

    renderNavigation();

    const statusText = (await screen.findByRole('status')).textContent ?? '';
    expect(statusText).toContain('Plano Premium');
    expect(statusText).toContain('Ativo');
    expect(screen.queryByRole('link', { name: /Plano Premium/ })).toBeNull();
  });

  it('fails closed when the subscription status cannot be confirmed', async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve(
      name === 'get_company_subscription_status'
        ? { data: null, error: new Error('subscription lookup failed') }
        : { data: false, error: null },
    ));

    renderNavigation();

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('get_company_subscription_status', {
        p_company_id: 'company-1',
      });
    });
    expect(screen.queryByRole('link', { name: /Plano Premium/ })).toBeNull();
    expect(screen.queryByText('Premium ativo')).toBeNull();
  });

  it('does not reuse the previous company status after switching companies', async () => {
    const resolvers: Array<(value: { data: { premium_access: boolean }; error: null }) => void> = [];
    mockRpc.mockImplementation((name: string) => name === 'get_company_subscription_status'
      ? new Promise((resolve) => resolvers.push(resolve))
      : Promise.resolve({ data: false, error: null }));

    const view = renderNavigation('company-1');
    await waitFor(() => expect(resolvers).toHaveLength(1));
    resolvers[0]({ data: { premium_access: false }, error: null });
    expect(await screen.findByRole('link', { name: /Plano Premium/ })).toBeTruthy();

    view.rerender(<AppNavigation basePath="" role="admin" companyId="company-2" />);
    await waitFor(() => expect(resolvers).toHaveLength(2));
    expect(screen.queryByRole('link', { name: /Plano Premium/ })).toBeNull();

    resolvers[1]({ data: { premium_access: false }, error: null });
    expect(await screen.findByRole('link', { name: /Plano Premium/ })).toBeTruthy();
  });
});
