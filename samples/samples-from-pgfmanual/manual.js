window.MathJax = {
  loader: {
    load: ['[tex]/textmacros', '[custom]/tikz.js'],
    paths: {custom: '../../build'}
  },
  tex: {packages: {'[+]': ['textmacros', 'tikz']}},
  startup: {typeset: false}
};

function showLoadError(message) {
  const status = document.getElementById('render-status');
  status.textContent = message;
  status.hidden = false;
}

// Keep definitions local and end any trailing TeX comment before closing the group.
async function renderTeX(source, display) {
  const math = await MathJax.tex2svgPromise('{' + source + '\n}', {display});
  const error = math.querySelector('[data-mjx-error], [data-mml-node="merror"]');
  if (error) {
    throw new Error(error.getAttribute('data-mjx-error') || 'この例を描画できませんでした。');
  }
  return math;
}

// The code listing marks picture boundaries so prose never enters math mode.
async function renderInline(input) {
  const result = document.createDocumentFragment();
  const setup = input.querySelector('[data-tikz-setup]')?.textContent || '';
  for (const node of input.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      // A TeX comment suppresses the line break and indentation that follow it.
      result.append(node.textContent.replace(/%[^\n]*\n[ \t]*/g, ''));
    } else if (node.hasAttribute('data-inline-tikz')) {
      const source = node.textContent.replace(/^\$([\s\S]*)\$$/, '$1');
      try {
        result.append(await renderTeX(setup + source, false));
      } catch (error) {
        const notice = document.createElement('span');
        notice.className = 'inline-error';
        notice.textContent = '［描画エラー　' + (error.message || error) + '］';
        result.append(notice);
      }
    }
  }
  return result;
}

async function renderExamples() {
  try {
    if (!MathJax.startup.promise) throw new Error('MathJax を CDN から読み込めませんでした。');
    await MathJax.startup.promise;
    if (!MathJax.tex2svgPromise) throw new Error('SVG 出力を初期化できませんでした。');
    // With automatic typesetting off, install the SVG and Explorer styles explicitly.
    MathJax.startup.document.updateDocument();
  } catch (error) {
    showLoadError('描画を開始できませんでした。' + (error.message || error));
    return;
  } finally {
    clearTimeout(startupTimer);
  }

  document.getElementById('render-status').hidden = true;
  for (const example of document.querySelectorAll('article')) {
    const output = example.querySelector('.result');
    const input = example.querySelector('details code') || example.querySelector('code');
    const inline = input.querySelector('[data-inline-tikz]');
    try {
      const result = inline ? await renderInline(input) : await renderTeX(input.textContent, true);
      output.classList.toggle('inline-picture', Boolean(inline));
      output.replaceChildren(result);
    } catch (error) {
      output.textContent = '描画エラー　' + (error.message || error);
    }
  }
}

let startupTimer;
document.addEventListener('DOMContentLoaded', () => {
  startupTimer = setTimeout(() => {
    showLoadError('初期化が完了していません。MathJax の CDN と ../../build/tikz.js の読み込みを確認してください。');
  }, 15000);
});
window.addEventListener('load', renderExamples, {once: true});
