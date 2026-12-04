export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

export const HTTP_FETCHER = Symbol('HTTP_FETCHER')

const ERROR_BODY_EXCERPT_LENGTH = 200

const STATUS_DESCRIPTIONS: Record<number, string> = {
  401: 'não autorizado',
  403: 'acesso negado',
  404: 'não encontrado',
  429: 'limite de requisições',
}

export class ProviderRequestError extends Error {
  readonly status: number | null

  constructor(status: number | null, message: string) {
    super(message)
    this.name = 'ProviderRequestError'
    this.status = status
  }
}

export function defaultFetcher(): Fetcher {
  return (url, init) => fetch(url, init)
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function bodyExcerpt(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim().replace(/\s+/g, ' ')
    return text ? `: ${text.slice(0, ERROR_BODY_EXCERPT_LENGTH)}` : ''
  } catch {
    return ''
  }
}

function describeStatus(status: number): string {
  const description = STATUS_DESCRIPTIONS[status]
  return description ? `HTTP ${status} (${description})` : `HTTP ${status}`
}

export async function requestProvider(
  fetcher: Fetcher,
  providerLabel: string,
  url: string,
  options: { headers?: Record<string, string>; timeoutMs: number; method?: 'GET' | 'POST'; body?: RequestInit['body'] },
): Promise<Response> {
  let response: Response
  try {
    response = await fetcher(url, {
      method: options.method,
      headers: options.headers,
      body: options.body,
      signal: AbortSignal.timeout(options.timeoutMs),
    })
  } catch (error) {
    throw new ProviderRequestError(null, `${providerLabel}: falha de rede (${messageOf(error)})`)
  }
  if (!response.ok) {
    throw new ProviderRequestError(response.status, `${providerLabel}: ${describeStatus(response.status)}${await bodyExcerpt(response)}`)
  }
  return response
}

export async function readJson(response: Response, providerLabel: string): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    throw new ProviderRequestError(response.status, `${providerLabel}: resposta não é JSON válido`)
  }
}
