// 用五个短码值核对拼版顺序。
export const miniTemplate = {
  panels: [
    {
      name: 1,
      index: 0,
      width: 5,
      height: 5,
      paperNumberDisabled: true,
      printElements: [
        {
          printElementType: { type: 'text', title: '二维码' },
          options: {
            textType: 'qrcode',
            field: 'qr',
            testData: '01',
            hideTitle: true,
            top: 0.57,
            left: 0.57,
            width: 13.04,
            height: 13.04,
          },
        },
      ],
    },
  ],
};

export const miniData = Array.from({ length: 5 }, (_, i) => ({ qr: String(i + 1).padStart(2, '0') }));
