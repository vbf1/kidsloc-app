import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: basePath || '/',
    name: 'KidsLoc App',
    short_name: 'KidsLoc',
    description: 'Gestão inteligente para locadoras de brinquedos e eventos.',
    start_url: basePath ? `${basePath}/` : '/',
    scope: basePath ? `${basePath}/` : '/',
    display: 'standalone',
    background_color: '#171329',
    theme_color: '#7046c4',
    icons: [
      { src: `${basePath}/kidsloc-logo.jpg`, sizes: 'any', type: 'image/jpeg', purpose: 'any' },
    ],
  };
}
