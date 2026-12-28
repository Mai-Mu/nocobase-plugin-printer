// 页面入口不加载设计器和排版器，列表和对话框共享请求参数和错误转换。
export const pageSize = 50;

export function errorText(e: any) {
  return e?.response?.data?.errors?.[0]?.message || e?.message || String(e);
}
