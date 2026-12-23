import { describe, expect, it, vi } from 'vitest';
import { mcpServerName, mcpTokenEnv, normalizeMcpIdentity } from '../../common/mcp-identity';
import { confirmed, identify, tool } from '../mcp/target';

const identity = {
  customerName: '示例客户',
  customerCode: 'acme',
  environmentName: '环境一',
  environmentCode: 'qa',
  production: false,
};

describe('客户和环境标识', () => {
  it('名称可本地化，编码规范化后无分隔符冲突，连接名和密钥变量一一对应', () => {
    const id = normalizeMcpIdentity({ ...identity, customerCode: ' ACME ' });
    expect(id).toEqual(identity);
    expect(mcpServerName(id)).toBe('orchisky_printer_acme_qa');
    expect(mcpTokenEnv(id)).toBe('ORCHISKY_PRINTER_ACME_QA_TOKEN');
    for (const code of ['1', 'x_y', 'test-prod', 'qa.test', '中', 'x'.repeat(11)]) {
      expect(normalizeMcpIdentity({ ...identity, environmentCode: code })).toBeNull();
    }
    expect(normalizeMcpIdentity({ ...identity, customerName: 'a\nb' })).toBeNull();
    expect(tool.inputSchema.required).toEqual(['operation', 'target']);
  });

  it('常用生产编码、生产名称及显式标记都触发保护', () => {
    for (const environmentCode of ['prod', 'prod2', 'PRODUCTION', 'prd', 'live']) {
      expect(normalizeMcpIdentity({ ...identity, environmentCode })?.production).toBe(true);
    }
    for (const environmentName of ['正式环境', '生产线', '线上', 'Production']) {
      expect(normalizeMcpIdentity({ ...identity, environmentName })?.production).toBe(true);
    }
    expect(normalizeMcpIdentity({ ...identity, production: true })?.production).toBe(true);
  });

  it('确认值绑定实例、密钥和时间，不接受篡改或过期的确认', () => {
    const prod = { ...identity, production: true };
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const { productionChallenge } = JSON.parse(identify(prod, 'test-key').content[0].text);
      expect(confirmed(prod, 'test-key', productionChallenge)).toBe(true);
      expect(confirmed(prod, 'other-key', productionChallenge)).toBe(false);
      expect(confirmed({ ...prod, customerCode: 'other' }, 'test-key', productionChallenge)).toBe(false);
      expect(confirmed({ ...prod, environmentCode: 'live' }, 'test-key', productionChallenge)).toBe(false);
      expect(confirmed(prod, 'test-key', 'yes')).toBe(false);
      expect(confirmed(prod, 'test-key', productionChallenge + '.')).toBe(false);
      clock.mockReturnValue(now + 300000);
      expect(confirmed(prod, 'test-key', productionChallenge)).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });
});
