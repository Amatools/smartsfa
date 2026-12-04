const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeTestSankhyaAuthenticationAction,
} = require('../../src/billing/sankhya_authentication_management_helpers');

function createDeps(overrides = {}) {
  const calls = {
    fetch: [],
    abortTimeout: [],
    urlSearchParams: [],
  };

  class URLSearchParamsMock {
    constructor(input) {
      calls.urlSearchParams.push(input);
      this._input = input;
    }

    [Symbol.iterator]() {
      if (typeof this._input === 'string') {
        return new URLSearchParams(this._input)[Symbol.iterator]();
      }
      if (this._input && typeof this._input === 'object') {
        return Object.entries(this._input)[Symbol.iterator]();
      }
      return [][Symbol.iterator]();
    }
  }

  const deps = {
    requestBody: {},
    sankhyaProductionUrl: 'https://api.sankhya.com.br/authenticate',
    sankhyaSandboxUrl: 'https://api.sandbox.sankhya.com.br/authenticate',
    fetchImpl: async (url, init) => {
      calls.fetch.push({ url, init });
      return {
        status: 200,
        async text() {
          return JSON.stringify({ ok: true, token: 'abc' });
        },
      };
    },
    createAbortSignalTimeout: (timeoutMs) => {
      calls.abortTimeout.push(timeoutMs);
      return `signal:${timeoutMs}`;
    },
    urlSearchParamsClass: URLSearchParamsMock,
    ...overrides,
  };

  return { deps, calls };
}

test('executeTestSankhyaAuthenticationAction validates environment', async () => {
  const { deps } = createDeps({
    requestBody: {
      environment: 'dev',
      clientId: 'id',
      clientSecret: 'secret',
      xToken: 'token',
    },
  });

  const result = await executeTestSankhyaAuthenticationAction(deps);

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_environment');
});

test('executeTestSankhyaAuthenticationAction validates missing credentials', async () => {
  const { deps } = createDeps({
    requestBody: {
      environment: 'prod',
      clientId: '',
      clientSecret: 'secret',
      xToken: 'token',
    },
  });

  const result = await executeTestSankhyaAuthenticationAction(deps);

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'missing_credentials');
});

test('executeTestSankhyaAuthenticationAction returns JSON payload from upstream', async () => {
  const { deps, calls } = createDeps({
    requestBody: {
      environment: 'prod',
      clientId: 'id_prod',
      clientSecret: 'secret_prod',
      xToken: 'token_prod',
    },
    fetchImpl: async (url, init) => {
      calls.fetch.push({ url, init });
      return {
        status: 201,
        async text() {
          return JSON.stringify({ access_token: 'xyz', token_type: 'bearer' });
        },
      };
    },
  });

  const result = await executeTestSankhyaAuthenticationAction(deps);

  assert.equal(result.status, 201);
  assert.equal(result.body.access_token, 'xyz');
  assert.equal(calls.fetch.length, 1);
  assert.equal(calls.fetch[0].url, 'https://api.sankhya.com.br/authenticate');
  assert.equal(calls.fetch[0].init.headers['x-token'], 'token_prod');
  assert.equal(calls.fetch[0].init.signal, 'signal:15000');
  assert.equal(calls.abortTimeout.length, 1);
  assert.equal(calls.abortTimeout[0], 15000);
});

test('executeTestSankhyaAuthenticationAction falls back to URL encoded payload parsing', async () => {
  const { deps } = createDeps({
    requestBody: {
      environment: 'homolog',
      clientId: 'id_h',
      clientSecret: 'secret_h',
      xToken: 'token_h',
    },
    fetchImpl: async () => ({
      status: 200,
      async text() {
        return 'access_token=abc123&token_type=bearer';
      },
    }),
  });

  const result = await executeTestSankhyaAuthenticationAction(deps);

  assert.equal(result.status, 200);
  assert.equal(result.body.access_token, 'abc123');
  assert.equal(result.body.token_type, 'bearer');
});

test('executeTestSankhyaAuthenticationAction maps upstream errors to sankhya_unavailable', async () => {
  const { deps } = createDeps({
    requestBody: {
      environment: 'prod',
      clientId: 'id_p',
      clientSecret: 'secret_p',
      xToken: 'token_p',
    },
    fetchImpl: async () => {
      throw new Error('network_down');
    },
  });

  const result = await executeTestSankhyaAuthenticationAction(deps);

  assert.equal(result.status, 502);
  assert.equal(result.body.error, 'sankhya_unavailable');
  assert.equal(result.body.error_description, 'network_down');
});
