// @ts-ignore
import pkg from '../../package.json';
import { useApp } from '@nocobase/client';
import { useCallback } from 'react';

export function useT() {
  const app = useApp();
  return useCallback(
    (key: string, values?: Record<string, unknown>): string =>
      String(app.i18n.t(key, { ...values, ns: [pkg.name, 'client'] })),
    [app],
  );
}
