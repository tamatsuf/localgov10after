const { app } = require('@azure/functions')
const { DefaultAzureCredential, getBearerTokenProvider } = require('@azure/identity')
const OpenAI = require('openai')

const resultSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    after10: { type: 'string' },
    aiRoles: { type: 'array', items: { type: 'string' } },
    humanRoles: { type: 'array', items: { type: 'string' } },
    firstStep: { type: 'string' },
  },
  required: ['title', 'after10', 'aiRoles', 'humanRoles', 'firstStep'],
  additionalProperties: false,
}

const credential = new DefaultAzureCredential()
const tokenProvider = getBearerTokenProvider(credential, 'https://ai.azure.com/.default')

app.http('generate', {
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request) => {
    let input
    try {
      input = await request.json()
    } catch {
      return { status: 400, jsonBody: { error: 'Request body must be valid JSON.' } }
    }

    const role = typeof input?.role === 'string' ? input.role.trim() : ''
    const theme = typeof input?.theme === 'string' ? input.theme.trim() : ''
    const idea = typeof input?.idea === 'string' ? input.idea.trim() : ''

    if (!role || !theme || !idea || role.length > 200 || theme.length > 200 || idea.length > 2000) {
      return { status: 400, jsonBody: { error: 'Role, theme, and idea are required and must be within the allowed length.' } }
    }

    const endpoint = process.env.FOUNDRY_PROJECT_ENDPOINT?.trim()
    const deployment = process.env.FOUNDRY_DEPLOYMENT_NAME?.trim()

    if (!endpoint || !deployment) {
      console.error('Foundry configuration is missing:', {
        endpointConfigured: Boolean(endpoint),
        deploymentConfigured: Boolean(deployment),
      })
      return { status: 503, jsonBody: { error: 'Generation service is not configured.' } }
    }

    try {
      const client = new OpenAI({
        apiKey: tokenProvider,
        baseURL: `${endpoint.replace(/\/+$/, '')}/openai/v1`,
        maxRetries: 0,
        timeout: 120_000,
      })

      const response = await client.responses.create({
        model: deployment,
        instructions: [
          '10年後のまちの未来を考えるアシスタントです。',
          '参加者の立場、テーマ、希望を尊重し、まちに暮らす人にとって具体的で前向きな案を日本語で作成してください。',
          'title、after10、aiRoles、humanRoles、firstStepの5項目だけを返してください。',
        ].join('\n'),
        input: JSON.stringify({ role, theme, idea }),
        max_output_tokens: 400,
        text: {
          format: {
            type: 'json_schema',
            name: 'future_idea',
            strict: true,
            schema: resultSchema,
          },
        },
      })

      if (!response.output_text) {
        throw new Error('The model returned no output text.')
      }

      return {
        headers: { 'content-type': 'application/json; charset=utf-8' },
        jsonBody: JSON.parse(response.output_text),
      }
    } catch (error) {
      console.error('Failed to generate future idea:', {
        name: error?.name,
        message: error?.message,
        status: error?.status,
        code: error?.code,
      })
      return { status: 502, jsonBody: { error: 'Failed to generate the future idea.' } }
    }
  },
})
