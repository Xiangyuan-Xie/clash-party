export interface Challenge {
  id: string
  node: string
  protocol: string
  method: string
  server: string
  prompt: string
  expires: number
  state: 'pending' | 'submitted' | 'cancelled' | 'expired' | 'rejected' | 'approved'
}
