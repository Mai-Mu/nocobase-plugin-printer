// 离线 HTML 的界面层。每次排版都让包内实际的 page.js 在独立文档内运行。
(() => {
  const element = (id) => document.getElementById(id);
  const actions = [...document.querySelectorAll('nav button')];
  const presets = JSON.parse(element('fixtures').textContent);
  const source = new TextDecoder().decode(
    Uint8Array.from(atob(element('runtime').textContent), (c) => c.charCodeAt(0)),
  );
  const format = (value) => JSON.stringify(value, null, 2);
  const draft = ({ category, template, data, layout }) => ({
    category,
    template: format(template),
    data: format(data),
    layout: format(layout),
  });
  const drafts = presets.map(draft);
  const editor = element('editor'),
    paper = element('paper'),
    stage = element('stage');
  const select = element('preset');
  for (const [i, item] of presets.entries()) {
    const p = item.template.pages[0];
    select.add(new Option(item.name + '　' + p.width + ' × ' + p.height + ' mm', String(i)));
  }
  let tab = 'template',
    frame,
    output,
    current = 0,
    index = 0,
    revision = 0;
  function message(s, mode = 'ready') {
    element('status').dataset.mode = mode;
    element('status').textContent = s;
  }
  function edit() {
    drafts[index][tab] = editor.value;
    revision++;
    element('render').disabled = false;
    element('print').disabled = true;
    message('输入已更新。重新排版后可打印或另存 PDF。', 'warning');
  }
  function switchTab(key) {
    tab = key;
    for (const node of actions) {
      node.setAttribute('aria-pressed', String(node.dataset.key === key));
      if (node.dataset.key === key) editor.setAttribute('aria-label', node.textContent);
    }
    editor.value = drafts[index][key];
    editor.scrollTop = 0;
    editor.scrollLeft = 0;
  }
  function loadPreset() {
    index = Number(select.value);
    element('category').value = drafts[index].category;
    element('zoom').value = 'fit';
    switchTab('template');
    render();
  }
  function paint() {
    if (!output || !frame) return;
    const { width, height } = output.pages[current];
    const w = (width * 96) / 25.4,
      h = (height * 96) / 25.4;
    const scale =
      element('zoom').value === 'fit'
        ? Math.max(0.01, Math.min((stage.clientWidth - 42) / w, (stage.clientHeight - 42) / h))
        : Number(element('zoom').value);
    paper.style.width = w * scale + 'px';
    paper.style.height = h * scale + 'px';
    Object.assign(frame.style, { width: w + 'px', height: h + 'px', transform: 'scale(' + scale + ')' });
    for (const [i, sheet] of Array.from(frame.contentDocument.querySelectorAll('.sheet')).entries())
      sheet.classList.toggle('hidden-in-preview', i !== current);
    element('dimensions').textContent = width + ' × ' + height + ' mm';
    element('total').textContent = current + 1 + ' / ' + output.pages.length;
    element('prev').disabled = !current;
    element('next').disabled = current + 1 === output.pages.length;
    element('metrics').textContent =
      output.rows + ' 条数据 · ' + output.boards + ' 个画板 · ' + Math.round(scale * 100) + '%';
  }
  function parse(key) {
    try {
      return JSON.parse(drafts[index][key].replace(/^\uFEFF/, ''));
    } catch (e) {
      throw Error(actions.find((n) => n.dataset.key === key).textContent + ' · ' + e.message);
    }
  }
  async function render() {
    const token = ++revision;
    element('print').disabled = true;
    element('render').disabled = true;
    element('next').disabled = true;
    element('prev').disabled = true;
    element('metrics').textContent = '';
    element('total').textContent = '0 / 0';
    element('dimensions').textContent = '';
    current = 0;
    output = undefined;
    paper.replaceChildren();
    paper.style.width = '0';
    paper.style.height = '0';
    message('正在校验和排版…');
    try {
      const category = drafts[index].category,
        template = parse('template');
      const data = [parse('data')].flat();
      const layout = category === 'LABEL' ? parse('layout') : null;
      if (!data.length || data.some((row) => !row || typeof row !== 'object' || Array.isArray(row)))
        throw Error('请在样例数据中提供一个对象或一组记录。');
      if (!template || typeof template !== 'object' || Array.isArray(template)) throw Error('请输入完整的模板对象。');
      if (data.length * (template.pages?.length || 1) > 1000) throw Error('画板数与记录数的乘积不能超过 1000。');
      if (
        layout != null &&
        (!layout || typeof layout !== 'object' || Array.isArray(layout) || layout.layoutVersion !== 2)
      )
        throw Error('标签拼版应为 layoutVersion 2 对象。无需拼版时请填 null。');
      const viewer = document.createElement('iframe');
      viewer.title = '实际打印页面';
      paper.append(viewer);
      frame = viewer;
      const doc = viewer.contentDocument;
      doc.open();
      doc.write('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body></body></html>');
      doc.close();
      const script = doc.createElement('script');
      script.text = source;
      doc.head.append(script);
      const result = await viewer.contentWindow.layout({
        groups: [{ category, template, layout, data, name: presets[index].name, code: presets[index].key }],
        output: { format: 'pdf', encoding: 'binary', scope: 'sheet' },
        ...(template.pages?.length === 1 ? { sample: { copies: 1 } } : {}),
        locale: 'zh',
      });
      if (token !== revision) return;
      if (result.error) throw Error(result.error);
      const screen = doc.createElement('style');
      screen.textContent =
        '@media screen{html,body{overflow:hidden!important}.hidden-in-preview{display:none!important}.sheet{margin:0!important}}';
      doc.head.append(screen);
      output = { ...result, boards: template.pages.length, rows: data.length };
      paint();
      element('print').disabled = false;
      message(
        result.warning || '已生成 ' + result.pages.length + ' 页。预览缩放不改变实际纸张尺寸。',
        result.warning ? 'warning' : 'ready',
      );
    } catch (error) {
      if (token !== revision) return;
      paper.replaceChildren();
      message(error.message || '排版失败，请检查输入。', 'error');
    } finally {
      if (token === revision) element('render').disabled = false;
    }
  }
  editor.oninput = edit;
  editor.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      render();
    }
  };
  element('category').onchange = (e) => {
    drafts[index].category = e.target.value;
    edit();
  };
  for (const node of actions) node.onclick = () => switchTab(node.dataset.key);
  select.onchange = loadPreset;
  element('reset').onclick = () => {
    const original = draft(presets[index]);
    if (
      JSON.stringify(original) !== JSON.stringify(drafts[index]) &&
      !confirm('还原当前示例会清除本示例的本次修改。继续吗？')
    )
      return;
    drafts[index] = original;
    loadPreset();
  };
  element('open').onclick = () => element('file').click();
  element('file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const at = index,
      key = tab;
    try {
      if (file.size > 12 * 1024 * 1024) throw Error('请选择不超过 12 MiB 的 JSON 文件。');
      const value = await file.text();
      if (at === index && key === tab) {
        editor.value = value;
        edit();
      }
    } catch (error) {
      message(error.message, 'error');
    } finally {
      e.target.value = '';
    }
  };
  element('format').onclick = () => {
    try {
      editor.value = format(parse(tab));
      edit();
    } catch (e) {
      message(e.message, 'error');
    }
  };
  element('save').onclick = () => {
    try {
      const blob = new Blob([format(parse(tab)) + '\n'], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = presets[index].key + (tab === 'template' ? '' : '.' + tab) + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 3000);
    } catch (e) {
      message(e.message, 'error');
    }
  };
  element('render').onclick = render;
  element('prev').onclick = () => {
    current--;
    paint();
  };
  element('next').onclick = () => {
    current++;
    paint();
  };
  element('zoom').onchange = paint;
  element('print').onclick = () => {
    if (output && !element('print').disabled) frame.contentWindow.print();
  };
  new ResizeObserver(() => {
    if (output && element('zoom').value === 'fit') paint();
  }).observe(stage);
  loadPreset();
})();
