/**
 * @jest-environment node
 */
const express = require('express');
const http = require('http');
const { mountDemoFixtures } = require('../server/demoFixtures');
const { emptyState } = require('../server/bizdevStore');


function getText(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
  });
}

describe('Milestone 5.5 production launch isolation', () => {
  const oldPilot = process.env.MP_PRIVATE_PILOT;
  const oldFixtures = process.env.MP_BIZDEV_FIXTURES_ENABLED;
  const oldDemo = process.env.BIZDEV_DEMO;

  afterEach(() => {
    if (oldPilot === undefined) delete process.env.MP_PRIVATE_PILOT; else process.env.MP_PRIVATE_PILOT = oldPilot;
    if (oldFixtures === undefined) delete process.env.MP_BIZDEV_FIXTURES_ENABLED; else process.env.MP_BIZDEV_FIXTURES_ENABLED = oldFixtures;
    if (oldDemo === undefined) delete process.env.BIZDEV_DEMO; else process.env.BIZDEV_DEMO = oldDemo;
  });

  test('live storage starts in manual mode rather than demo mode', () => {
    process.env.BIZDEV_DEMO = '0';
    expect(emptyState().mode).toBe('manual');
    process.env.BIZDEV_DEMO = '1';
    expect(emptyState().mode).toBe('demo');
  });

  test('fictional fixture routes are unavailable unless explicitly enabled for isolated verification', async () => {
    process.env.MP_PRIVATE_PILOT = '1';
    delete process.env.MP_BIZDEV_FIXTURES_ENABLED;
    const app = express();
    mountDemoFixtures(app);
    const server = await new Promise((resolve) => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    try {
      const response = await getText(server.address().port, '/api/bizdev-fixtures/allentown/directory.csv');
      expect(response.status).toBe(404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('fictional fixture routes work only after explicit private fixture enablement', async () => {
    process.env.MP_PRIVATE_PILOT = '1';
    process.env.MP_BIZDEV_FIXTURES_ENABLED = '1';
    const app = express();
    mountDemoFixtures(app);
    const server = await new Promise((resolve) => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    try {
      const response = await getText(server.address().port, '/api/bizdev-fixtures/allentown/directory.csv');
      expect(response.status).toBe(200);
      expect(response.text).toContain('Keystone Detail Services');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
