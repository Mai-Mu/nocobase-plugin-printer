import React, { useRef, useState, useEffect } from 'react';
import { Button, Radio, Space, message } from 'antd';
import { useT } from '../locale';
import { defaultPrinter } from './connection';

interface Props {
  id?: string;
  value?: boolean;
  onChange?: (silent: boolean) => void;
  disabled?: boolean;
}

// 表单只存打印方式。打印机按操作员电脑解析，不能把配置人员的设备名保存到共享场景。
export function PrintMethod({ id, value, onChange, disabled }: Props) {
  const t = useT();
  const [choice, setChoice] = useState(false);
  const silent = value ?? choice;
  return (
    <Space wrap size="small">
      <Radio.Group
        id={id}
        aria-label={t('Helper.Method')}
        disabled={disabled}
        value={silent}
        onChange={(event) => {
          const next = event.target.value;
          setChoice(next);
          onChange?.(next);
        }}
        options={[
          { value: false, label: t('Helper.Browser') },
          { value: true, label: t('Helper.Silent') },
        ]}
      />
      {silent && <CheckHelper disabled={disabled} />}
    </Space>
  );
}

function CheckHelper({ disabled }: { disabled?: boolean }) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  const current = useRef<AbortController>();
  useEffect(() => () => current.current?.abort(), []);
  async function check() {
    if (current.current) return;
    const local = new AbortController();
    current.current = local;
    setChecking(true);
    try {
      const printer = await defaultPrinter(t);
      if (!local.signal.aborted) message.success(t('Helper.Default', { printer }));
    } catch (error) {
      if (!local.signal.aborted) message.error(error.message);
    } finally {
      if (!local.signal.aborted) setChecking(false);
      current.current = undefined;
    }
  }
  return (
    <Button
      size="small"
      type="link"
      style={{ paddingInline: 0 }}
      onClick={check}
      disabled={disabled}
      loading={checking}
    >
      {t('Helper.Check')}
    </Button>
  );
}
