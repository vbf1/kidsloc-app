import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/message-schedules/',
}));

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    default: (props: { href: string; children: ReactNode; [key: string]: unknown }) =>
      createElement('a', props, props.children),
  };
});

import { WorkspaceModuleTabs } from '../components/workspace-module-tabs';

afterEach(() => cleanup());

describe('WorkspaceModuleTabs', () => {
  it('groups related routes and marks only the current section as active', () => {
    render(
      <WorkspaceModuleTabs
        ariaLabel="Comunicação com clientes"
        items={[
          { label: 'Mensagens', href: '/app/communications/' },
          { label: 'Agendamentos', href: '/app/message-schedules/' },
          { label: 'Retornos de orçamentos', href: '/app/followups/' },
        ]}
      />,
    );

    expect(screen.getByRole('navigation', { name: 'Comunicação com clientes' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Agendamentos' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Mensagens' }).getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('link', { name: 'Retornos de orçamentos' }).getAttribute('aria-current')).toBeNull();
  });
});
