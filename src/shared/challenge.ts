export interface Challenge {
  id: string
  reason?: 'input' | 'response' | 'deadline' | 'connection' | 'authentication'
  sessionId?: string
  kind?: 'text' | 'credentials' | 'select' | 'confirm' | 'browser'
  username?: string
  choices?: string[]
  url?: string
  node: string
  protocol: string
  method: string
  server: string
  prompt: string
  expires: number
  state: 'pending' | 'submitted' | 'cancelled' | 'expired' | 'rejected' | 'approved'
}
