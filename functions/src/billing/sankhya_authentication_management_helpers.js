async function executeTestSankhyaAuthenticationAction({
  requestBody,
  sankhyaProductionUrl,
  sankhyaSandboxUrl,
  fetchImpl,
  createAbortSignalTimeout,
  urlSearchParamsClass,
}) {
  const environment = String(requestBody?.environment ?? '')
    .trim()
    .toLowerCase();
  const clientId = String(requestBody?.clientId ?? '').trim();
  const clientSecret = String(requestBody?.clientSecret ?? '').trim();
  const xToken = String(requestBody?.xToken ?? '').trim();

  if (!['homolog', 'prod'].includes(environment)) {
    return {
      status: 400,
      body: {
        error: 'invalid_environment',
        error_description: 'Use homolog ou prod.',
      },
    };
  }

  if (!clientId || !clientSecret || !xToken) {
    return {
      status: 400,
      body: {
        error: 'missing_credentials',
        error_description: 'Client Id, Client Secret e X-Token sao obrigatorios.',
      },
    };
  }

  const targetUrl =
    environment === 'prod' ? sankhyaProductionUrl : sankhyaSandboxUrl;

  const formBody = new urlSearchParamsClass({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'client_credentials',
  });

  try {
    const sankhyaResponse = await fetchImpl(targetUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-token': xToken,
      },
      body: formBody,
      signal: createAbortSignalTimeout(15000),
    });

    const bodyText = await sankhyaResponse.text();
    let payload = {};
    try {
      payload = JSON.parse(bodyText);
    } catch (_) {
      payload = Object.fromEntries(new urlSearchParamsClass(bodyText));
    }

    return {
      status: sankhyaResponse.status,
      body: payload,
    };
  } catch (error) {
    return {
      status: 502,
      body: {
        error: 'sankhya_unavailable',
        error_description: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

module.exports = {
  executeTestSankhyaAuthenticationAction,
};
