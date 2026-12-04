import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'

const SAFE_5XX_MESSAGES: Record<number, string> = {
  [HttpStatus.BAD_GATEWAY]: 'serviço externo indisponível',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'serviço temporariamente indisponível',
  [HttpStatus.GATEWAY_TIMEOUT]: 'tempo limite excedido no serviço externo',
}

function extractClientMessage(exception: HttpException): string {
  const status = exception.getStatus()
  if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
    return SAFE_5XX_MESSAGES[status] ?? 'erro interno do servidor'
  }
  if (status === HttpStatus.NOT_FOUND) {
    const response = exception.getResponse()
    if (typeof response === 'object' && response !== null) {
      if ('message' in response && typeof response.message === 'string' && !response.message.startsWith('Cannot ')) {
        return response.message
      }
      if ('error' in response && typeof response.error === 'string' && response.error !== 'Not Found') {
        return response.error
      }
    }
    if (typeof response === 'string' && response.trim() !== '' && !response.startsWith('Cannot ')) {
      return response
    }
    return 'rota não encontrada'
  }
  if (status === HttpStatus.TOO_MANY_REQUESTS) {
    return 'muitas requisições; tente novamente em instantes'
  }

  const response = exception.getResponse()
  if (typeof response === 'string') return response
  if (typeof response === 'object' && response !== null) {
    if ('message' in response) {
      if (typeof response.message === 'string') return response.message
      if (Array.isArray(response.message) && typeof response.message[0] === 'string') return response.message[0]
    }
    if ('error' in response && typeof response.error === 'string') return response.error
  }
  return exception.message || 'requisição inválida'
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const reply = ctx.getResponse<FastifyReply>()
    const request = ctx.getRequest<FastifyRequest>()

    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        this.logger.error(`${request.method} ${request.url} -> ${status}: ${exception.message}`, exception.stack)
      }
      void reply.status(status).send({ error: extractClientMessage(exception) })
      return
    }

    const message = exception instanceof Error ? exception.message : String(exception)
    const stack = exception instanceof Error ? exception.stack : undefined
    this.logger.error(`${request.method} ${request.url} -> 500: ${message}`, stack)
    void reply.status(HttpStatus.INTERNAL_SERVER_ERROR).send({ error: 'erro interno do servidor' })
  }
}
