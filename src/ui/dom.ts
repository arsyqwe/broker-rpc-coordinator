type Child = Node | string;

/** Small element factory. Text always goes in as text nodes, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

export function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const element = el('button', { type: 'button', class: className }, label);
  element.addEventListener('click', onClick);
  return element;
}

export function field(label: string, control: HTMLElement, hint = ''): HTMLLabelElement {
  return el('label', { class: 'field' }, el('span', {}, label), control, ...(hint ? [el('small', {}, hint)] : []));
}
