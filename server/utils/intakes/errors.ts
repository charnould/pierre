export type IntakeErrorCode = 'not_found' | 'forbidden' | 'invalid' | 'conflict'

export class IntakesError extends Error {
  readonly code: IntakeErrorCode

  constructor(message: string, code: IntakeErrorCode = 'invalid') {
    super(message)
    this.code = code
    this.name = 'IntakesError'
  }
}
