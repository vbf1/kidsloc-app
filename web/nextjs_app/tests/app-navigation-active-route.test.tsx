import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

const mockRpc = vi.hoisted(() => vi.fn());
const mockPathname = vi.hoisted(() => ({ value: '/app/' }));

vi.mock('../lib/supabase', () => ({ supabase: { rpc: mockRpc } }));
vi.mock('next/navigation', () => ({ usePathname: () => mockPathname.value }));
vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return { default: (props: { href: string; children: ReactNode; [key: string]: unknown }) => createElement('a', props, props.children) };
});

import { AppNavigation } from '../components/app-navigation';

beforeEach(() => {
  mockPathname.value = '/app/';
  mockRpc.mockImplementation((name: string) => Promise.resolve(
    name === 'get_company_subscription_status'
      ? { data: { premium_access: false }, error: null }
      : { data: false, error: null },
  ));
});
afterEach(() => cleanup());

function activeLabels() {
  return [...screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')]
    .map((link) => link.textContent?.trim() ?? '')
    .map((label) => label.replace(/\s+/g, ' '));
}

describe('AppNavigation active route state', () => {
  it('marks only Início on the workspace root', () => {
    render(<AppNavigation basePath="" role="admin" companyId="company-1" />);
    expect(new Set(activeLabels())).toEqual(new Set(['Início']));
  });

  it('does not mark Início on the reports route', () => {
    mockPathname.value = '/app/reports/';
    render(<AppNavigation basePath="" role="admin" companyId="company-1" />);
    expect(new Set(activeLabels())).toEqual(new Set(['Financeiro']));
  });

  it('shows only one menu destination for the calendar route', () => {
    mockPathname.value = '/app/calendar/';
    render(<AppNavigation basePath="" role="admin" companyId="company-1" />);
    expect(new Set(activeLabels())).toEqual(new Set(['Agenda']));
  });


  it('uses the dynamic viewport height for the mobile more menu', () => {
    render(<AppNavigation basePath="" role="admin" companyId="company-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir mais opções' }));
    expect(screen.getByRole('region', { name: 'Mais opções de navegação' }).className).toContain('max-h-[86dvh]');
  });

  it('does not fall back to Início on a secondary route without a primary menu item', () => {
    mockPathname.value = '/app/message-schedules/';
    render(<AppNavigation basePath="" role="admin" companyId="company-1" />);
    expect(new Set(activeLabels())).toEqual(new Set());
  });
});
