'use strict';

const form = document.querySelector('form');
const status = document.querySelector('#status');
const join = form.querySelector('button');
form.addEventListener('submit', async event => {
  event.preventDefault();
  join.disabled = true;
  try {
    status.textContent = await window.tumanDesktop.join(form.elements.invitation.value);
  } catch {
    status.textContent = 'Не удалось открыть комнату.';
  } finally { join.disabled = false; }
});
