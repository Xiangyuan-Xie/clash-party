import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, Input, HeroUIProvider, Radio, RadioGroup, Spinner } from '@heroui/react'
import { ThemeProvider } from 'next-themes'
import { LuShieldCheck, LuTimer } from 'react-icons/lu'
import type { Challenge } from '../../shared/challenge'
import '@renderer/assets/main.css'

interface View extends Challenge {
  labels: Record<string, string>
}
const bridge = (
  window as unknown as {
    challenge: {
      read: () => Promise<View>
      onChange: (cb: () => void) => void
      answer: (id: string, s: string, user?: string) => Promise<boolean>
    }
  }
).challenge
function Dialog({ data }: { data: View }): React.JSX.Element {
  const [now, tick] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const left = Math.max(0, Math.ceil((data.expires - now) / 1000))
  const { labels } = data
  const credentials = data.kind === 'credentials'
  const terminal = data.state === 'expired' || data.state === 'rejected'
  const showTimer = !!data.kind && data.kind !== 'text' && !busy && !terminal
  useEffect(() => {
    if (!showTimer) return
    const id = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(id)
  }, [showTimer])
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!left || busy || terminal) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const answer = String(fields.get('response') ?? 'yes')
    const user = credentials ? String(fields.get('username') ?? '') : undefined
    for (const input of form.querySelectorAll(
      'input[type=password]'
    ) as NodeListOf<HTMLInputElement>)
      input.value = ''
    setBusy(true)
    setFailed(false)
    const ok = await bridge.answer(data.id, answer, user).catch(() => false)
    if (!ok) {
      setBusy(false)
      setFailed(true)
    }
  }
  return (
    <form
      autoComplete="off"
      className="bg-background text-foreground flex min-h-screen flex-col gap-4 p-6"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') window.close()
      }}
    >
      <header className="flex items-center gap-2">
        <LuShieldCheck size={23} className="text-primary" />
        <h1 className="font-semibold text-lg">{labels.title}</h1>
        {showTimer && (
          <span className="ml-auto flex items-center gap-1 text-sm tabular-nums text-default-500">
            <LuTimer />
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </span>
        )}
      </header>
      <section className="border-divider border-b pb-3 text-sm break-all">
        <div className="font-medium">
          {data.protocol === 'openvpn' ? 'OpenVPN' : data.protocol} / <bdi>{data.node}</bdi>
        </div>
        <div className="text-default-500 mt-1" dir="ltr">
          {data.server}
        </div>
      </section>
      {terminal ? (
        <p className="my-auto text-center text-danger" role="alert">
          {labels.error}
        </p>
      ) : busy ? (
        <div role="status" className="my-auto flex flex-col items-center gap-4 text-center text-sm">
          <Spinner size="lg" />
          {labels.waiting}
        </div>
      ) : (
        <>
          {data.prompt && (
            <p
              className="text-sm whitespace-pre-wrap break-words max-h-24 overflow-auto"
              dir="auto"
            >
              {data.prompt}
            </p>
          )}
          {credentials && (
            <Input
              name="username"
              label={labels.username}
              autoComplete="off"
              defaultValue={data.username}
              autoFocus={!data.username}
              isRequired
              maxLength={512}
              isDisabled={!left || busy}
            />
          )}
          {data.kind === 'select' ? (
            <RadioGroup name="response" isRequired isDisabled={busy}>
              {data.choices?.map((choice) => (
                <Radio value={choice} key={choice}>
                  {choice}
                </Radio>
              ))}
            </RadioGroup>
          ) : data.kind === 'browser' ? (
            <bdi className="break-all">{data.url}</bdi>
          ) : (
            data.kind !== 'confirm' && (
              <Input
                name="response"
                type="password"
                isRequired
                autoFocus={!credentials || !!data.username}
                autoComplete={credentials ? 'off' : 'one-time-code'}
                maxLength={512}
                label={credentials ? labels.password : labels.response}
                isDisabled={!left || busy}
                isInvalid={failed}
                errorMessage={labels.error}
              />
            )
          )}
        </>
      )}
      <footer className="mt-auto flex justify-end gap-2">
        <Button type="button" variant="flat" onPress={() => window.close()}>
          {terminal ? labels.verify : labels.cancel}
        </Button>
        {!terminal && !busy && (
          <Button type="submit" color="primary" isDisabled={!left}>
            {credentials ? labels.login : data.kind === 'browser' ? labels.browser : labels.verify}
          </Button>
        )}
      </footer>
    </form>
  )
}

const container = document.getElementById('root')
if (!container) throw new Error('Missing authentication form')
const root = createRoot(container)
let generation = 0
function refresh(): void {
  const current = ++generation
  void bridge
    .read()
    .then((data) => {
      if (current !== generation) return
      if (!data) {
        window.close()
        return
      }
      root.render(
        <HeroUIProvider>
          <ThemeProvider attribute="class" defaultTheme="system">
            <Dialog key={data.id + data.state} data={data} />
          </ThemeProvider>
        </HeroUIProvider>
      )
    })
    .catch(() => window.close())
}
bridge.onChange(refresh)
refresh()
