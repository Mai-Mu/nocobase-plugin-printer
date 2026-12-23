// 每个应用只有一个导入目标。编码不允许含分隔符，避免不同客户/环境拼出相同的连接名。
export type McpIdentity = {
  customerName: string;
  customerCode: string;
  environmentName: string;
  environmentCode: string;
  production: boolean;
};

export function isProduction(code: string, name: string) {
  return (
    /^(?:prod(?:uction)?|prd|live)\d*$/i.test(code.trim()) ||
    /生产|正式|线上|\b(?:prod(?:uction)?|prd|live)\b/i.test(name)
  );
}

export function normalizeMcpIdentity(input: unknown): McpIdentity | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = input as Record<string, unknown>;
  const clean = (s: unknown) => (typeof s === 'string' ? s.trim() : '');
  const customerName = clean(row.customerName);
  const environmentName = clean(row.environmentName);
  const customerCode = clean(row.customerCode).toLowerCase();
  const environmentCode = clean(row.environmentCode).toLowerCase();
  const code = /^[a-z][a-z0-9]{0,9}$/;
  const label = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,48}$/u;
  if (
    !code.test(customerCode) ||
    !code.test(environmentCode) ||
    !label.test(customerName) ||
    !label.test(environmentName) ||
    typeof row.production !== 'boolean'
  ) {
    return null;
  }
  return {
    customerName,
    customerCode,
    environmentName,
    environmentCode,
    production: row.production || isProduction(environmentCode, environmentName),
  };
}

export function mcpServerName(id: McpIdentity) {
  return `orchisky_printer_${id.customerCode}_${id.environmentCode}`;
}

export function mcpTokenEnv(id: McpIdentity) {
  return mcpServerName(id).toUpperCase() + '_TOKEN';
}

export function sameMcpTarget(a: McpIdentity, b: McpIdentity) {
  return mcpServerName(a) === mcpServerName(b) && a.production === b.production;
}
