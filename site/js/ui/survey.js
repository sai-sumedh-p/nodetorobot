// "How was it?": a questionnaire for a class or a test with a group.
import { h, icon } from './dom.js';
import { BEFORE, KNEW, OPEN, SUS, cleanSurvey } from '../core/survey.js';
import { store } from '../core/store.js';

export function survey(root) {
  const a = cleanSurvey(store.data.survey) || { sus: SUS.map(() => null), study: false };
  const say = h('p', { class: 'keep-say', role: 'status' });
  const next = h(
    'div',
    { class: 'row', hidden: true },
    h('a', { class: 'btn', href: '#progress/report' }, icon('right', 18), 'Now make your report'),
  );
  const left = () => a.sus.filter((x) => x === null).length;
  const keep = () => {
    store.setSurvey(cleanSurvey({ ...a, at: new Date().toISOString() }));
    const n = left();
    say.textContent = n
      ? `Saved in this browser. ${n} of the ten statements ${n === 1 ? 'is' : 'are'} still open.`
      : 'Saved in this browser. Thank you!';
    next.hidden = false;
  };
  const choice = (name, text, labels, value, on, ends) =>
    h(
      'fieldset',
      { class: 'sv-q' },
      h('legend', {}, text),
      h(
        'div',
        { class: 'sv-row' },
        ends && h('span', { class: 'fine' }, ends[0]),
        labels.map((t, i) =>
          h(
            'label',
            {},
            h('input', {
              type: 'radio',
              name,
              value: String(i),
              checked: value === i,
              onchange: () => {
                on(i);
                keep();
              },
            }),
            h('span', {}, t),
          ),
        ),
        ends && h('span', { class: 'fine' }, ends[1]),
      ),
    );
  root.append(
    h(
      'div',
      { class: 'wrap survey prose' },
      h('h1', {}, 'How was it?'),
      h(
        'p',
        { class: 'lede' },
        'Five minutes that help to make this site better. There are no right answers, and nobody is graded here: the website is.',
      ),
      h(
        'p',
        {},
        'Your answers stay in this browser. They go only into the report that you save yourself and hand in. Were you given a number, such as P07? Then write that into the report instead of your name.',
      ),
      h('h2', {}, 'What did you know before?'),
      BEFORE.map(([k, t]) =>
        choice(`sv-${k}`, t, KNEW, a[k], (i) => {
          a[k] = i;
        }),
      ),
      h('h2', {}, 'Ten statements'),
      h('p', {}, 'Do not think too long. Take what comes to mind first.'),
      SUS.map((t, i) =>
        choice(
          `sv-s${i}`,
          `${i + 1}. ${t}`,
          ['1', '2', '3', '4', '5'],
          a.sus[i] === null ? null : a.sus[i] - 1,
          (k) => {
            a.sus[i] = k + 1;
          },
          ['I disagree', 'I agree'],
        ),
      ),
      h('h2', {}, 'In your own words'),
      OPEN.map(([k, t]) =>
        h(
          'label',
          { class: 'field sv-open' },
          h('span', {}, t),
          h(
            'textarea',
            {
              rows: 3,
              maxlength: 1500,
              onchange: (e) => {
                a[k] = e.target.value;
                keep();
              },
            },
            a[k] || '',
          ),
        ),
      ),
      h('h2', {}, 'May the answers be used?'),
      h(
        'label',
        { class: 'tick' },
        h('input', {
          type: 'checkbox',
          checked: a.study,
          onchange: (e) => {
            a.study = e.target.checked;
            keep();
          },
        }),
        h(
          'span',
          {},
          'My answers and times may be used in a study or a paper, without my name. I take part because I want to, and I can say no at any time.',
        ),
      ),
      h(
        'p',
        { class: 'fine' },
        'Without this tick, your answers are still useful to repair mistakes, but they appear in no study.',
      ),
      say,
      next,
      h(
        'p',
        { class: 'fine' },
        'The ten statements are the System Usability Scale by John Brooke (1986). Many programs have been rated with it, so the result can be compared.',
      ),
    ),
  );
}
