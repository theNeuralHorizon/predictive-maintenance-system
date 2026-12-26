import React from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import Dashboard from '../src/pages/Dashboard';
import { brokenRules, nextReading } from '../src/services/machines';

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ user: { name: 'Demo', provider: 'github' }, logout: () => {} }),
}));

const HEALTHY = { anomaly: false, failure_probability: 0.12, prediction: 0 };
const FAILING = { anomaly: true, failure_probability: 0.62, prediction: 1 };
const WEIGHTS = [{ feature: 'Rotational speed [rpm]', importance: 0.33 }];
const EARLY_DRIFT = { status: 'insufficient_data', current_samples: 7 };

let predict;
let sent;

const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  sent = [];
  predict = async () => reply(HEALTHY);
  vi.stubGlobal('fetch', async (url, options) => {
    if (url.endsWith('/explain')) return reply(WEIGHTS);
    if (url.endsWith('/drift')) return reply(EARLY_DRIFT);
    sent.push(JSON.parse(options.body));
    return predict();
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('shows the probability the service returned for the reading it was sent', async () => {
  render(<Dashboard />);
  await tick();
  expect(sent).toHaveLength(1);
  expect(sent[0].rotational_speed).toBeGreaterThan(0);
  expect(screen.getByText('88%')).toBeTruthy();
  expect(screen.getByText('OPTIMAL')).toBeTruthy();
});

test('is critical whenever the model predicts a failure', async () => {
  predict = async () => reply(FAILING);
  render(<Dashboard />);
  await tick();
  expect(screen.getByText('CRITICAL')).toBeTruthy();
  expect(screen.getByText('Outlier Flagged')).toBeTruthy();
});

test('says so when no result comes back, then recovers', async () => {
  predict = async () => { throw new TypeError('Failed to fetch'); };
  render(<Dashboard />);
  await tick();
  expect(screen.getByRole('alert').textContent).toContain('did not return a result');
  expect(screen.getByText('NO RESULT')).toBeTruthy();
  expect(screen.queryByText('OPTIMAL')).toBeNull();

  predict = async () => reply(HEALTHY);
  await tick(2000);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('OPTIMAL')).toBeTruthy();
});

test('asks for a new sign-in when the token has expired', async () => {
  predict = async () => reply({ detail: 'Could not validate credentials' }, 401);
  render(<Dashboard />);
  await tick();
  expect(screen.getByRole('alert').textContent).toContain('sign in again');
});

test('waits for a slow answer instead of sending more readings', async () => {
  let answer;
  predict = () => new Promise(resolve => { answer = resolve; });
  render(<Dashboard />);
  await tick(20000);
  expect(sent).toHaveLength(1);
  await act(async () => answer(reply(HEALTHY)));
  await tick(2000);
  expect(sent).toHaveLength(2);
});

test('drops an answer about the machine that was selected before', async () => {
  let answer;
  predict = () => new Promise(resolve => { answer = resolve; });
  const first = predict;
  predict = async () => reply(HEALTHY);
  render(<Dashboard />);
  await tick();
  predict = first;
  await tick(2000);
  const old = answer;
  predict = async () => reply(HEALTHY);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'H29420' } });
  await tick();
  await act(async () => old(reply(FAILING)));
  expect(screen.getByText('OPTIMAL')).toBeTruthy();
});

test('shows how many readings the drift test still needs', async () => {
  render(<Dashboard />);
  await tick();
  fireEvent.click(screen.getByText('drift'));
  await tick();
  expect(screen.getByText('The test needs 50 readings. The service has 7 so far.')).toBeTruthy();
});

test('normal readings break no rule and an injected fault always does', () => {
  for (const machine of ['M14860', 'L47180', 'H29420']) {
    for (let i = 0; i < 500; i++) {
      expect(brokenRules(nextReading(null, { machine }))).toEqual([]);
      expect(brokenRules(nextReading(null, { machine, fault: true }))).not.toEqual([]);
    }
  }
});
