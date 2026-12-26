import React from 'react';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { Tooltip, theme } from 'antd';

// 普通说明与 Form.Item 的问号保持一致，键盘用户聚焦时也能查看。
export function Help({ title }: { title: React.ReactNode }) {
  const { token } = theme.useToken();
  if (!title) return null;
  return (
    <Tooltip title={title} trigger={['hover', 'focus', 'click']}>
      <QuestionCircleOutlined
        tabIndex={0}
        aria-label={typeof title === 'string' ? title : undefined}
        style={{ color: token.colorTextTertiary, cursor: 'help', marginInlineStart: 4, fontSize: token.fontSize }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      />
    </Tooltip>
  );
}
