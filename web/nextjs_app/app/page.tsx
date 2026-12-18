'use client';

import { useEffect } from 'react';
import { supabase } from '../lib/supabase';

export default function HomePage() {
  useEffect(() => {
    let active = true;

    async function redirectToEntry() {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
      let destination = `${basePath}/login/`;

      try {
        if (supabase) {
          const { data, error } = await supabase.auth.getSession();
          if (!error && data.session?.user) {
            destination = `${basePath}/app/`;
          }
        }
      } catch {
        // If session verification fails, send the visitor to the login screen.
      }

      if (active) {
        window.location.replace(destination);
      }
    }

    void redirectToEntry();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="grid min-h-screen place-items-center bg-[#111019] px-5 text-white">
      <p role="status" className="rounded-2xl border border-white/10 bg-white/5 px-6 py-5 text-sm text-white/75">
        Abrindo o KidsLoc...
      </p>
    </main>
  );
}
