import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, Input, HeroUIProvider } from '@heroui/react'
import { ThemeProvider } from 'next-themes'
import { LuShieldCheck, LuTimer } from 'react-icons/lu'
import type { Challenge } from '../../shared/challenge'
import '@renderer/assets/main.css'

interface View extends Challenge {
  labels: Record<'title' | 'cancel' | 'verify' | 'response' | 'error', string>
}
declare global {
  interface Window {
    challenge: { read: () => Promise<View>; answer: (s: string) => Promise<boolean> }
  }
}
function Dialog({ data }: { data: View }): React.JSX.Element {
  const [now, tick] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const left = Math.max(0, Math.ceil((data.expires - now) / 1000))
  const { labels } = data
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (!left && !busy) window.close()
  }, [left, busy])
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!left || busy) return
    const input = event.currentTarget.elements.namedItem('response') as HTMLInputElement
    const answer = input.value
    input.value = ''
    setBusy(true)
    setFailed(false)
    const ok = await window.challenge.answer(answer).catch(() => false)
    if (!ok) {
      setBusy(false)
      setFailed(true)
    }
  }
  return (
    <form
      className="bg-background text-foreground flex min-h-screen flex-col gap-4 p-6"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') window.close()
      }}
    >
      <header className="flex items-center gap-2">
        <LuShieldCheck size={23} className="text-primary" />
        <h1 className="font-semibold text-lg">{labels.title}</h1>
        <span className="ml-auto flex items-center gap-1 text-sm tabular-nums text-default-500">
          <LuTimer />
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
      </header>
      <section className="border-divider border-b pb-3 text-sm break-all">
        <div className="font-medium">
          {data.protocol === 'openvpn' ? 'OpenVPN' : data.protocol} / <bdi>{data.node}</bdi>
        </div>
        <div className="text-default-500 mt-1" dir="ltr">
          {data.server}
        </div>
      </section>
      <p className="text-sm whitespace-pre-wrap break-words max-h-24 overflow-auto" dir="auto">
        {data.prompt}
      </p>
      <Input
        name="response"
        type="password"
        isRequired
        autoFocus
        autoComplete="one-time-code"
        maxLength={512}
        label={labels.response}
        isDisabled={!left || busy}
        isInvalid={failed}
        errorMessage={labels.error}
      />
      <footer className="mt-auto flex justify-end gap-2">
        <Button type="button" variant="flat" onPress={() => window.close()}>
          {labels.cancel}
        </Button>
        <Button type="submit" color="primary" isDisabled={!left || busy} isLoading={busy}>
          {labels.verify}
        </Button>
      </footer>
    </form>
  )
}

void window.challenge
  .read()
  .then((data) => {
    const root = document.getElementById('root')
    if (!data || !root) {
      window.close()
      return
    }
    createRoot(root).render(
      <HeroUIProvider>
        <ThemeProvider attribute="class" defaultTheme="system">
          <Dialog data={data} />
        </ThemeProvider>
      </HeroUIProvider>
    )
  })
  .catch(() => window.close())
