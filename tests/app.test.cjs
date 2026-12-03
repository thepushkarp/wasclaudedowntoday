const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../public/app.js'), 'utf8');
const healthy = {
  answer: 'NO', down: false, currently_down: false,
  current_status: { level: 'ok', label: 'All systems operational right now' },
  reason: 'Anthropic reports Claude as operational right now.',
  checked_at: '2026-09-29T12:00:00Z', timezone: 'Asia/Kolkata', incidents: [],
};
const active = {
  ...healthy, answer: 'YES', down: true, currently_down: true,
  current_status: { level: 'degraded', label: 'Degraded right now' },
  reason: 'Anthropic reports an active Claude incident today.',
  incidents: [{ name: 'Elevated API errors', status: 'investigating' }],
};
const resolved = {
  ...healthy, answer: 'YES', down: true,
  reason: 'There was a Claude incident earlier today, and Anthropic has marked it resolved.',
  incidents: [{ name: 'Elevated API errors', status: 'resolved' }],
};

// Model only the browser boundary; execute the unmodified application and its polling callback.
class Element {
  children = [];
  text = '';
  listeners = {};
  disabled = false;
  set textContent(value) { this.text = value; this.children = []; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  get firstChild() { return this.children[0]; }
  appendChild(child) { this.children.push(child); return child; }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  getContext() { return null; }
}

async function load({ githubStatus = 200 } = {}) {
  const nodes = new Map();
  const state = { payload: healthy, fail: false };
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, new Element());
    return nodes.get(id);
  };
  node('github-star').pathname = '/thepushkarp/wasclaudedowntoday';
  node('github-star-count').hidden = true;
  const context = vm.createContext({
    document: {
      getElementById: node,
      createElement: () => new Element(),
      createTextNode: text => Object.assign(new Element(), { textContent: text }),
    },
    window: { matchMedia: () => ({ addEventListener() {} }) },
    navigator: {}, URLSearchParams,
    setInterval(callback) { state.poll = callback; },
    fetch: async url => {
      if (url === 'https://api.github.com/repos/thepushkarp/wasclaudedowntoday') {
        return { ok: githubStatus === 200, status: githubStatus, json: async () => ({ stargazers_count: 0 }) };
      }
      return { ok: !state.fail, status: state.fail ? 502 : 200, json: async () => state.payload };
    },
  });
  vm.runInContext(source, context);
  await new Promise(setImmediate);
  return { node, state, run: code => vm.runInContext(code, context) };
}

test('the GitHub star count shows zero and stays hidden when GitHub rate-limits the request', async () => {
  const { node } = await load();
  assert.equal(node('github-star-count').textContent, '0');
  assert.equal(node('github-star-count').hidden, false);
  assert.equal(node('github-star').ariaLabel, 'Star on GitHub (0 stars)');

  const { node: rateLimitedNode } = await load({ githubStatus: 429 });
  assert.equal(rateLimitedNode('github-star-count').hidden, true);
  assert.equal(rateLimitedNode('current-status').textContent, healthy.current_status.label);
});

test('each category exhausts all 15 jokes before repeating, including shuffle boundaries', async () => {
  const { run } = await load();
  for (const key of ['no', 'yesActive', 'yesResolved']) {
    run(`delete QUIP_POOLS.${key}`);
    let last;
    for (let cycle = 0; cycle < 5; cycle++) {
      const jokes = Array.from({ length: 15 }, () => run(`pickQuip('${key}')`));
      assert.equal(new Set(jokes).size, 15);
      assert.notEqual(jokes[0], last);
      last = jokes.at(-1);
    }
  }
  assert.equal(run('new Set(Object.values(QUIPS).flat()).size'), 45);
});

test('polling keeps the joke stable; manual refresh and category transitions rotate appropriately', async () => {
  const { node, state, run } = await load();
  const original = node('quip').textContent;
  await state.poll();
  assert.equal(node('quip').textContent, original);
  await node('refresh-btn').listeners.click();
  assert.notEqual(node('quip').textContent, original);
  for (const [payload, key] of [[active, 'yesActive'], [resolved, 'yesResolved'], [healthy, 'no']]) {
    state.payload = payload;
    await state.poll();
    assert.equal(run(`QUIPS.${key}.includes(currentQuip)`), true);
    assert.equal(node('quip').textContent, run('currentQuip'));
  }
});

test('today and current status remain distinct for active and resolved incidents', async () => {
  const { node, state } = await load();
  assert.equal(node('answer').textContent, 'No.');
  for (const [payload, className] of [[active, 'answer-yes'], [resolved, 'answer-yes-resolved']]) {
    state.payload = payload;
    await state.poll();
    assert.equal(node('answer').textContent, 'Yes.');
    assert.equal(node('answer').firstChild.className, `answer-word ${className}`);
    assert.equal(node('reason').textContent, payload.reason);
    assert.equal(node('current-status').textContent, payload.current_status.label);
    assert.match(node('incidents').textContent, /Elevated API errors/);
  }
  assert.match(node('date').textContent, /^Last checked /);
});

test('failure hides humor and incidents, and a manual retry restores the status', async () => {
  const { node, state } = await load();
  state.payload = active;
  await state.poll();
  state.fail = true;
  await state.poll();
  assert.equal(node('answer').textContent, '?');
  assert.equal(node('quip').textContent, '');
  assert.equal(node('incidents').textContent, '');
  assert.match(node('reason').textContent, /Live status is unavailable/);
  assert.equal(node('refresh-btn').disabled, false);
  state.fail = false;
  state.payload = healthy;
  await node('refresh-btn').listeners.click();
  assert.equal(node('answer').textContent, 'No.');
  assert.ok(node('quip').textContent);
  assert.equal(node('refresh-btn').ariaLabel, 'Refresh Claude status');
  assert.equal(node('refresh-btn').ariaBusy, 'false');
});
