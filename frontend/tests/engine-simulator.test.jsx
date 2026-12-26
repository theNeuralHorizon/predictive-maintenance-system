import React from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';
import EngineSimulator from '../src/components/EngineSimulator';

vi.mock('axios');

const READING = {
  engine_rpm: 2500,
  oil_pressure_psi: 40,
  coolant_temp_c: 90,
  vibration_level: 0.5,
  engine_temp_c: 100,
};
const HEALTHY = { data: { anomaly: false, failure_probability: 0.1 } };
const FAILING = { data: { anomaly: true, failure_probability: 0.8 } };

let stream;

beforeEach(() => {
  vi.stubGlobal('EventSource', class {
    constructor() { stream = this; }
    close() {}
  });
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<EngineSimulator />);
  fireEvent.click(screen.getByText('Start Stream'));
});

afterEach(() => {
  cleanup();
  axios.post.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const send = async (count) => {
  for (let i = 0; i < count; i++) {
    await act(async () => stream.onmessage({ data: JSON.stringify(READING) }));
  }
};

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

test('shows the result the service returned', async () => {
  axios.post.mockResolvedValue(FAILING);
  await send(10);
  expect(screen.getByText('Failure Predicted')).toBeTruthy();
  expect(screen.getByText('80% Confidence')).toBeTruthy();
});

test('says the service is unavailable instead of inventing a failure', async () => {
  axios.post.mockRejectedValue(new Error('Network Error'));
  await send(10);
  expect(screen.queryByText('Failure Predicted')).toBeNull();
  expect(screen.getByText('Prediction unavailable')).toBeTruthy();
});

test('drops the last result when the service goes down, and keeps it dropped during a retry', async () => {
  axios.post.mockResolvedValueOnce(HEALTHY);
  await send(10);
  expect(screen.getByText('Nominal')).toBeTruthy();

  axios.post.mockRejectedValueOnce(new Error('Network Error'));
  await send(1);
  expect(screen.queryByText('Nominal')).toBeNull();

  axios.post.mockReturnValueOnce(deferred().promise);
  await send(1);
  expect(screen.queryByText('Nominal')).toBeNull();
  expect(screen.getByText('Prediction unavailable')).toBeTruthy();
});

test('recovers when the service comes back', async () => {
  axios.post.mockRejectedValueOnce(new Error('Network Error'));
  await send(10);
  axios.post.mockResolvedValueOnce(HEALTHY);
  await send(1);
  expect(screen.getByText('Nominal')).toBeTruthy();
  expect(screen.queryByText('Prediction unavailable')).toBeNull();
});

test('ignores an old answer that arrives after a newer one', async () => {
  const slow = deferred();
  axios.post.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(FAILING);
  await send(11);
  expect(screen.getByText('Failure Predicted')).toBeTruthy();
  await act(async () => slow.resolve(HEALTHY));
  expect(screen.getByText('Failure Predicted')).toBeTruthy();
});
