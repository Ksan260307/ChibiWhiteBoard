/**
 * DOM の極小ヘルパ。フレームワークは使わない。
 */

/**
 * 要素を組み立てる。
 *
 *   el('button', { class: 'btn', dataset: { id: 3 }, text: 'ok' })
 *   el('div', { class: 'row' }, child1, child2)
 *
 * @param {string} tag
 * @param {Record<string, any>} [attrs]
 * @param {...(Node|string|null|undefined|Array<Node|string>)} children
 * @returns {HTMLElement}
 */
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = String(value);
      else if (key === 'html') node.innerHTML = String(value);
      else if (key === 'dataset') {
        for (const [dk, dv] of Object.entries(value)) {
          if (dv === null || dv === undefined) continue;
          node.dataset[dk] = String(dv);
        }
      } else if (key === 'style' && typeof value === 'object') {
        for (const [prop, propValue] of Object.entries(value)) {
          if (propValue === null || propValue === undefined) continue;
          // カスタムプロパティ(--x)は setProperty でないと効かない
          if (prop.startsWith('--')) node.style.setProperty(prop, String(propValue));
          else node.style[prop] = propValue;
        }
      } else if (key === 'on' && typeof value === 'object') {
        for (const [type, handler] of Object.entries(value)) node.addEventListener(type, handler);
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  appendAll(node, children);
  return node;
}

/**
 * @param {Node} parent
 * @param {Array<any>} children
 */
export function appendAll(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) appendAll(parent, child);
    else if (typeof child === 'string' || typeof child === 'number') {
      parent.appendChild(document.createTextNode(String(child)));
    } else {
      parent.appendChild(child);
    }
  }
}

/**
 * 子要素をすべて捨てる。
 * @param {Node} node
 */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement|null}
 */
export function qs(selector, root = document) {
  return /** @type {HTMLElement|null} */ (root.querySelector(selector));
}

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement[]}
 */
export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

/**
 * addEventListener の戻り値で解除できる版。
 * @param {EventTarget} target
 * @param {string} type
 * @param {EventListener} handler
 * @param {AddEventListenerOptions|boolean} [options]
 * @returns {() => void}
 */
export function on(target, type, handler, options) {
  target.addEventListener(type, handler, options);
  return () => target.removeEventListener(type, handler, options);
}

/**
 * class を付け外しする。
 * @param {Element} node
 * @param {string} name
 * @param {boolean} state
 */
export function toggleClass(node, name, state) {
  node.classList.toggle(name, !!state);
}

/**
 * 指定セレクタに一致する最も近い祖先（自身を含む）を返す。
 * @param {EventTarget|null} target
 * @param {string} selector
 * @param {Element} [root]
 * @returns {HTMLElement|null}
 */
export function closest(target, selector, root) {
  let node = /** @type {Element|null} */ (target);
  while (node && node !== root) {
    if (node.nodeType === 1 && node.matches && node.matches(selector)) {
      return /** @type {HTMLElement} */ (node);
    }
    node = node.parentElement;
  }
  if (node && node.nodeType === 1 && node.matches && node.matches(selector)) {
    return /** @type {HTMLElement} */ (node);
  }
  return null;
}

/**
 * モーダル内でフォーカスを閉じ込める。戻り値を呼ぶと解除。
 * @param {HTMLElement} container
 * @returns {() => void}
 */
export function trapFocus(container) {
  const selector =
    'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
  const handler = (event) => {
    if (event.key !== 'Tab') return;
    const items = qsa(selector, container).filter((n) => n.offsetParent !== null || n === document.activeElement);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  container.addEventListener('keydown', handler);
  return () => container.removeEventListener('keydown', handler);
}
