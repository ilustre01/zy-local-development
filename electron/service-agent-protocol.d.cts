declare namespace serviceAgentProtocol {
  type ServiceAgentCommand = {
    version: 1
    id: string
    action: 'restart-core'
    actorUserId: string
    issuedAt: number
    expiresAt: number
    signature: string
  }

  function createSignedServiceAgentCommand(
    actorUserId: string,
    secret: string,
    now?: number,
  ): ServiceAgentCommand

  function verifySignedServiceAgentCommand(
    value: unknown,
    secret: string,
    now?: number,
  ): ServiceAgentCommand | null
}

export = serviceAgentProtocol
