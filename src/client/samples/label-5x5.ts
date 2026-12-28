// 用五个短码值核对拼版顺序。静区包含在给定尺寸中。
export const miniTemplate = {
  schemaVersion: 1,
  pages: [
    {
      width: 5,
      height: 5,
      elements: [
        { id: 'qr', type: 'qr', x: 0.2, y: 0.2, size: 4.6, value: { field: 'qr' }, sample: '01', quietZone: 1 },
      ],
    },
  ],
};
export const miniData = Array.from({ length: 5 }, (_, i) => ({ qr: String(i + 1).padStart(2, '0') }));
