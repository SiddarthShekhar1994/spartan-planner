/**
 * The form in an opened dated row: date, type, weight and hours, each with its own error.
 * It only builds DOM. The values live in item-edit.js and the saving in dates.js.
 */
import { typeLabel } from '../format.js';
import { el, icon } from '../icons.js';
import { BASE_HOURS } from '../plan/build.js';

const HOURS_HINT = 'Regular time. If you get extended time, I add it on top.';

/**
 * @param ctx  {edit: from openEdit, on: {input(name, value), saveEdit(button), cancel}}
 */
export function editForm(item, ctx) {
  const { edit, on } = ctx;
  const id = (name) => `${name}-${item.id}`;
  const controls = {};
  const errors = {};

  const errorLine = (name) => {
    errors[name] = el('p', { class: 'field-err', id: id(`${name}-err`) }, icon('alert'), el('span', {}));
    return errors[name];
  };
  const paint = () => {
    for (const [name, line] of Object.entries(errors)) {
      const message = edit.errors[name] ?? '';
      line.hidden = !message;
      line.lastChild.textContent = message;
      if (message) controls[name]?.setAttribute('aria-invalid', 'true');
      else controls[name]?.removeAttribute('aria-invalid');
    }
  };

  const field = (name, label, control, hint = null) => {
    controls[name] = control;
    control.value = edit.values[name];
    control.addEventListener('input', () => {
      on.input(name, control.value);
      if (name === 'type') controls.hours.value = edit.values.hours;
      paint();
    });
    control.setAttribute('aria-describedby', [hint ? id(`${name}-hint`) : null, id(`${name}-err`)].filter(Boolean).join(' '));
    return el('div', { class: 'edit-field' },
      el('label', { class: 'field-label', for: id(name) }, label),
      control,
      hint ? el('p', { class: 'field-hint', id: id(`${name}-hint`) }, hint) : null,
      errorLine(name));
  };

  const number = (name) => el('input', { id: id(name), class: 'text-input', type: 'text', inputmode: 'decimal', autocomplete: 'off' });
  const select = el('select', { id: id('type'), class: 'text-input' },
    Object.keys(BASE_HOURS).map((type) => el('option', { value: type }, typeLabel(type))));
  const fields = [
    field('date', 'Date', el('input', { id: id('date'), class: 'date-in', type: 'date', min: '2000-01-01', max: '2100-12-31' })),
    field('type', 'Type', select),
    field('weight', 'Weight (percent of the grade)', number('weight')),
    field('hours', 'Hours', number('hours'), HOURS_HINT),
  ];

  const save = el('button', { type: 'submit', class: 'btn btn-primary btn-sm', id: id('save'), 'aria-describedby': id('form-err') }, 'Save');
  const onsubmit = (event) => {
    event.preventDefault();
    on.saveEdit(save);
  };
  const form = el('form', { class: 'edit-form', novalidate: true, onsubmit },
    el('div', { class: 'edit-fields' }, fields),
    errorLine('form'),
    el('div', { class: 'need-row' }, save,
      el('button', { type: 'button', class: 'btn btn-link btn-sm', onclick: on.cancel }, 'Cancel')));
  // Enter saves from the list too: a select doesn't submit its form on its own.
  select.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    form.requestSubmit();
  });
  paint();
  return form;
}
