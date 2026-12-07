'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

type WorkspaceModuleTab = {
  label: string;
  href: string;
};

type WorkspaceModuleTabsProps = {
  items: WorkspaceModuleTab[];
  ariaLabel: string;
};

export function WorkspaceModuleTabs({ items, ariaLabel }: WorkspaceModuleTabsProps) {
  const pathname = usePathname() ?? '';
  const currentPath = pathname.replace(/\\/+$/, '') || '/';

  return (
    <nav aria-label={ariaLabel} className="mb-5 max-w-full overflow-x-auto">
      <div className="flex min-w-max gap-1 border-b border-purple-100">
        {items.map((item) => {
          const targetPath = item.href.replace(/\\/+$/, '') || '/';
          const active = currentPath === targetPath || currentPath.endsWith(targetPath);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={active
                ? 'inline-flex min-h-10 items-center border-b-2 border-[#8054d8] px-3 py-2 text-sm font-bold text-[#6840bd]'
                : 'inline-flex min-h-10 items-center border-b-2 border-transparent px-3 py-2 text-sm font-medium text-gray-500 transition hover:border-purple-200 hover:text-[#6840bd]'}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
