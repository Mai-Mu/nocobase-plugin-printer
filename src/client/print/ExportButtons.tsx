import React, { useEffect, useRef, useState } from 'react';
import { DownOutlined, FileImageOutlined, FilePdfOutlined, FileTextOutlined } from '@ant-design/icons';
import { Button, Dropdown, Space, message } from 'antd';
import { exportDpis, type OutputFormat } from '../../common/render';
import { errorText } from '../library-derive';
import { useT } from '../locale';
import { exportFile, type ExportSource } from './export-derive';

type Props = ExportSource & {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  description: string;
};

export function ExportButtons({ disabled, onBusy, description, ...source }: Props) {
  const t = useT();
  const [toast, holder] = message.useMessage();
  const [pending, setPending] = useState<OutputFormat>();
  const active = useRef<AbortController>();
  useEffect(() => () => active.current?.abort(), []);
  if (!source.download) return null;

  async function save(format: OutputFormat, dpi = source.defaultDpi ?? 300) {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(format);
    onBusy(true);
    try {
      const warning = await exportFile(source, format, dpi, controller.signal, t);
      if (warning) toast.warning(warning);
    } catch (error) {
      if (!controller.signal.aborted) toast.error(errorText(error));
    } finally {
      active.current = undefined;
      if (!controller.signal.aborted) {
        setPending(undefined);
        onBusy(false);
      }
    }
  }

  return (
    <Space size={8} wrap>
      {holder}
      {(!source.formats || source.formats.includes('pdf')) && (
        <Button
          title={description}
          icon={<FilePdfOutlined />}
          loading={pending === 'pdf'}
          disabled={disabled || !!pending}
          onClick={() => save('pdf')}
        >
          {t('Export.PDF')}
        </Button>
      )}
      {source.formats?.includes('html') && (
        <Button
          title={description}
          icon={<FileTextOutlined />}
          loading={pending === 'html'}
          disabled={disabled || !!pending}
          onClick={() => save('html')}
        >
          {t('Export.HTML')}
        </Button>
      )}
      {(!source.formats || source.formats.includes('png')) && (
        <Dropdown.Button
          icon={<DownOutlined />}
          trigger={['click']}
          title={description + ' · ' + t('Export.PNGHint')}
          disabled={disabled || !!pending}
          loading={pending === 'png'}
          onClick={() => save('png')}
          menu={{
            items: exportDpis.map((dpi) => ({
              key: String(dpi),
              label: t('Export.PNG') + ' · ' + dpi + ' dpi',
            })),
            onClick: ({ key }) => save('png', Number(key)),
          }}
          buttonsRender={([main, more]) => [
            main,
            React.cloneElement(more as React.ReactElement, { 'aria-label': t('Export.Resolution') }),
          ]}
        >
          <FileImageOutlined /> {t('Export.PNG')}
        </Dropdown.Button>
      )}
    </Space>
  );
}
