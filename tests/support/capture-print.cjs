// 交给 page.evaluate，在调用系统打印前接收每一张实际排好的纸页，不访问打印设备。
module.exports = function capturePrint() {
  window.testSheets = [];
  const getter = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow').get;
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get() {
      const child = getter.call(this);
      if (child)
        child.print = () => {
          window.testSheets.push(Array.from(child.document.querySelectorAll('.sheet'), (s) => s.textContent));
          child.dispatchEvent(new child.Event('afterprint'));
        };
      return child;
    },
  });
};
