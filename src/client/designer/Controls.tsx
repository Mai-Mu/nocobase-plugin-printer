import React, { useState } from 'react';
import { Help } from '../Help';
import { AutoComplete, Button, Input, message, Select } from 'antd';
import type { SelectProps } from 'antd';
import { CopyOutlined, DownOutlined } from '@ant-design/icons';
import copy from 'copy-to-clipboard';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';

export function Field({
  label,
  children,
  hint,
  wide = false,
}: React.PropsWithChildren<{ label: React.ReactNode; hint?: React.ReactNode; wide?: boolean }>) {
  const theme = useKitTheme();
  return (
    <div
      style={{ gridColumn: wide ? '1 / -1' : undefined, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      <span style={{ color: theme.textSecondary, fontSize: 12 }}>
        {label}
        {hint && <Help title={hint} />}
      </span>
      {children}
    </div>
  );
}

export const fieldGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0,1fr))',
  gap: '10px 8px',
};

export function CopyPrompt({ label, prompt }: { label: string; prompt: string }) {
  const t = useT();
  const [toast, holder] = message.useMessage();
  return (
    <>
      {holder}
      <Button
        type="link"
        size="small"
        style={{ fontSize: 12, paddingInline: 2 }}
        icon={<CopyOutlined />}
        aria-label={label + ' · ' + t('复制提示词')}
        onClick={() => (copy(prompt) ? toast.success(t('Copied')) : toast.error(t('Copy failed')))}
      >
        {t('复制提示词')}
      </Button>
    </>
  );
}

type PresetProps = { label: string; placeholder: string; value?: string; onChange: (next?: string) => void };
export function PresetInput({
  label,
  placeholder,
  value,
  onChange,
  options,
}: PresetProps & { options: { value: string; label: string }[] }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const theme = useKitTheme();
  return (
    <AutoComplete
      aria-label={label}
      style={{ width: '100%', minWidth: 0, flex: 1 }}
      allowClear
      open={open}
      value={value || ''}
      placeholder={placeholder}
      onDropdownVisibleChange={(visible) => {
        setOpen(visible);
        if (!visible) setQuery('');
      }}
      onSearch={setQuery}
      onChange={(v) => onChange(v || undefined)}
      onSelect={() => {
        setQuery('');
        setOpen(false);
      }}
      options={options.filter((item) =>
        (item.label + ' ' + item.value).toLowerCase().includes(query.trim().toLowerCase()),
      )}
      filterOption={false}
      popupMatchSelectWidth={false}
      suffixIcon={<DownOutlined style={{ fontSize: 11, color: theme.textMuted, pointerEvents: 'none' }} />}
    />
  );
}
const fonts = [
  ['宋体', 'SimSun'],
  ['微软雅黑', 'Microsoft YaHei'],
  ['黑体', 'SimHei'],
  ['楷体', 'KaiTi'],
  ['仿宋', 'FangSong'],
  ['等线', 'DengXian'],
  ['苹方', 'PingFang SC'],
  ['思源黑体', 'Source Han Sans SC'],
  ['思源宋体', 'Source Han Serif SC'],
  ['Noto Sans CJK SC'],
  ['Arial'],
  ['Calibri'],
  ['Times New Roman'],
  ['Courier New'],
  ['Verdana'],
  ['Helvetica'],
].map(([name, family]) => ({ value: family || name, label: family ? name + ' · ' + family : name }));
export function FontInput(props: PresetProps) {
  return <PresetInput {...props} options={fonts} />;
}

export function ColorInput({ label, value, placeholder, onChange }: PresetProps) {
  const t = useT();
  const color = /^#[\da-f]{6}$/i.test(value) ? value : /^#[\da-f]{6}$/i.test(placeholder) ? placeholder : undefined;
  return (
    <Input
      aria-label={label}
      allowClear
      value={value || ''}
      onChange={(e) => onChange(e.target.value || undefined)}
      placeholder={placeholder}
      prefix={
        <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', width: 18, height: 18 }}>
          <input
            type="color"
            aria-label={label + ' · ' + t('选色')}
            title={label}
            value={color || '#000000'}
            onChange={(e) => onChange(e.target.value)}
            style={{
              width: 18,
              height: 18,
              cursor: 'pointer',
              padding: 0,
              border: 'none',
              opacity: color ? 1 : 0,
              background: 'transparent',
            }}
          />
          {!color && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                width: 15,
                height: 15,
                top: 1,
                left: 1,
                pointerEvents: 'none',
                border: '1px solid currentColor',
                background: 'linear-gradient(135deg,transparent 45%, currentColor 46% 54%, transparent 55%)',
                opacity: 0.45,
              }}
            />
          )}
        </span>
      }
    />
  );
}

// 用 placeholder 展示实际生效值，不触发 onChange。
export function PropertySelect({ fallback, ...props }: SelectProps<string> & { fallback: string }) {
  const t = useT();
  const theme = useKitTheme();
  return (
    <Select<string>
      placeholder={props.options?.find((option) => option.value === fallback)?.label}
      {...props}
      popupMatchSelectWidth={false}
      optionRender={({ value, label }) => (
        <>
          {label}
          {value === fallback && <span style={{ fontSize: 12, color: theme.danger }}> · {t('默认')}</span>}
        </>
      )}
    />
  );
}
