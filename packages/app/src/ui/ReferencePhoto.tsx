import { useState } from 'react';
import { mediaSource } from '../platform/mediaSource';
import { useT } from '../i18n/useT';

/** Missing or unsafe sources are visible, but never delete the stored record. */
export function ReferencePhoto({ file, alt }: { file: string; alt: string }) {
  const { t } = useT();
  const src = mediaSource(file, 'image');
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) {
    return <span className="reference-photo reference-photo--unavailable" role="img" aria-label={`${alt}: ${t('app.anchor.photoUnavailable')}`}>{t('app.anchor.photoUnavailable')}</span>;
  }
  return <img className="reference-photo" src={src} alt={alt} onError={() => setFailed(src)} />;
}
