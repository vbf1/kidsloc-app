import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';

const logoSrc = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/kidsloc-logo.jpg`;

export function AuthShell({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="kidsloc-auth-light flex min-h-[100svh] items-center justify-center bg-[#f8f7fc] px-4 py-3 sm:py-5 text-[#29243a]">
      <section className="w-full max-w-md rounded-3xl border border-purple-100 bg-white p-5 shadow-sm sm:p-8">
        <Link href="/" aria-label="Voltar para a página inicial do KidsLoc" className="mx-auto flex w-fit items-center justify-center">
          <Image src={logoSrc} alt="KidsLoc App — Locação de Brinquedos Mais Fácil e Organizada" width={100} height={100} priority className="size-[72px] rounded-2xl object-contain" />
        </Link>
        <Link href="https://kidsloc-apresentacao.vercel.app/" className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-purple-200 bg-purple-50 px-4 py-3 text-sm font-semibold text-[#7043c5] transition hover:bg-purple-100">Conheça o KidsLoc <span aria-hidden="true" className="ml-2">↗</span></Link>
        <h1 className="mt-4 text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-gray-500">{description}</p>
        <div className="mt-5">{children}</div>
      </section>
    </main>
  );
}

export const fieldClass = 'mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-[#211b32] caret-[#7043c5] placeholder:text-[#777187] placeholder:opacity-100 outline-none transition focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100';
export const primaryButtonClass = 'w-full rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#6d43c2] disabled:cursor-not-allowed disabled:opacity-50';
