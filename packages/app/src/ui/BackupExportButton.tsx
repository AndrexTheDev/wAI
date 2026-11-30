import { useState } from 'react';
import { assessBackupExport } from '@wai/shared';
import { useT } from '../i18n/useT';
import { saveExportFile } from '../platform/native';
import { exportFilename } from '../platform/exportFilename';
import { useApp } from '../store/AppStore';
import { ConfirmDialog } from './Confirm';
import { useToast } from './Toast';

/** Same export checks in Settings and in the storage-warning recovery path. */
export function BackupExportButton({ label, className }: { label: string; className: string }) {
  const { exportData } = useApp();
  const { t } = useT();
  const toast = useToast();
  const [pending, setPending] = useState<{ content: string; reason: 'too-large' | 'invalid' } | null>(null);

  const save = async (content: string) => {
    const path = await saveExportFile(exportFilename('wai-export'), content);
    toast.show(path ? t('app.share.fileSaved', { path }) : t('app.errors.generic'), path ? 'ok' : 'err');
  };
  const start = async () => {
    try {
      const content = exportData();
      const reason = assessBackupExport(content);
      if (reason !== 'eligible') {
        // The user confirms the exact snapshot that was checked.
        setPending({ content, reason });
        return;
      }
      await save(content);
    } catch {
      toast.show(t('app.errors.generic'), 'err');
    }
  };
  return <>
    <button type="button" className={className} onClick={() => void start()}>{label}</button>
    <ConfirmDialog
      open={pending !== null}
      title={t('app.settings.exportWarningTitle')}
      body={pending && <>
        <p>{t(pending.reason === 'too-large' ? 'app.settings.exportTooLarge' : 'app.settings.exportInvalid')}</p>
        <p>{t('app.settings.exportWarningScope')}</p>
      </>}
      confirmLabel={t('app.settings.exportAnyway')}
      cancelLabel={t('common.ctaCancel')}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        const snapshot = pending;
        setPending(null);
        if (snapshot) void save(snapshot.content);
      }}
    />
  </>;
}
