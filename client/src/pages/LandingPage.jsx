import { Card } from '../components/ui/Card.jsx'
import { Button } from '../components/ui/Button.jsx'
import { BrandMark } from '../components/ui/BrandMark.jsx'
import { useApp } from '../context/AppContext.jsx'
import { cn } from '../utils/classNames.js'

const modeCards = [
  {
    key: 'solo',
    label: 'Solo Mode',
    title: 'Personal focus, no noise.',
    description: 'Run a classic Pomodoro loop with custom durations, optional white noise, and clean browser notifications.',
    accent: 'Focus locally',
    bullets: ['Classic reverse countdown', 'Custom break durations', 'Quick settings access'],
  },
  {
    key: 'group',
    label: 'Group Mode',
    title: 'One room. One clock. Real-time accountability.',
    description: 'Create a live room with synced timers, shared tasks, online presence, and chat that keeps everyone aligned.',
    accent: 'Sync the room',
    bullets: ['Socket.io room sync', 'Task assignment board', 'Live members + chat'],
  },
]

function ModeCard({ mode, onOpenAuth }) {
  return (
    <Card
      as="button"
      type="button"
      data-mode={mode.key}
      className={cn(
        'landing-mode-card group h-full text-left',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70',
      )}
      onClick={() => onOpenAuth(mode.key)}
    >
      <div className="relative flex h-full flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-brand-200">{mode.label}</p>
            <h2 className="landing-mode-title mt-3 text-3xl font-semibold text-white">{mode.title}</h2>
          </div>
          <span className="landing-mode-accent shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-slate-950/40 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-slate-200">
            {mode.accent}
          </span>
        </div>

        <p className="max-w-xl text-sm leading-7 text-slate-300">{mode.description}</p>

        <div className="grid gap-2 sm:grid-cols-3">
          {mode.bullets.map((bullet) => (
            <div key={bullet} className="landing-mode-feature rounded-2xl border border-white/10 bg-slate-950/35 px-3 py-3 text-center text-sm text-slate-200">
              {bullet}
            </div>
          ))}
        </div>

        <div className="landing-mode-continue mt-auto pt-4 text-center text-sm text-slate-400">
          Click anywhere to continue
        </div>
      </div>
    </Card>
  )
}

export function LandingPage() {
  const { actions } = useApp()

  const handleOpenAuth = (mode) => {
    actions.setSelectedMode(mode)
    actions.openAuthModal(mode, 'login')
  }

  return (
    <div className="landing-page relative min-h-screen overflow-hidden px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      <header className="relative mx-auto flex max-w-7xl items-center justify-between gap-4">
        <BrandMark />
        <div className="hidden items-center gap-3 sm:flex">
          <span className="landing-header-tag rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs uppercase tracking-[0.24em] text-slate-300">
            Pomodoro + realtime sync
          </span>
        </div>
      </header>

      <main className="relative mx-auto mt-16 max-w-7xl">
        <section className="grid gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
          <div className="landing-copy space-y-8">
            <div className="landing-eyebrow inline-flex items-center gap-2 rounded-full border border-brand-300/20 bg-brand-400/10 px-4 py-2 text-sm text-brand-100">
              <span className="h-2 w-2 rounded-full bg-brand-300" />
              Productive focus for solo and team rooms
            </div>

            <div className="space-y-6">
              <h1 className="landing-headline max-w-4xl text-balance text-5xl font-semibold leading-tight text-white sm:text-6xl lg:text-7xl">
                Keep the clock honest.
                <span className="landing-headline-accent block">
                  Sync every session.
                </span>
              </h1>
              <p className="landing-intro max-w-2xl text-lg leading-8 text-slate-300 sm:text-xl">
                SyncTroop blends a polished Pomodoro workflow with live rooms, task ownership, and work-focused chat so the team sees the same timer, the same priorities, and the same progress.
              </p>
            </div>

            <div className="flex flex-wrap gap-4">
              <Button size="lg" onClick={() => handleOpenAuth('solo')}>
                Start Solo Mode
              </Button>
              <Button size="lg" variant="secondary" onClick={() => handleOpenAuth('group')}>
                Start / Join Group
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {[
                'Choose your own focus and break lengths',
                'Plan together with a shared timer, room tasks, and chat',
                'Classic Pomodoro: 25 minutes of focus, then a short break',
              ].map((item) => (
                <div key={item} className="landing-feature rounded-3xl border border-white/10 bg-white/5 px-4 py-4 text-sm leading-6 text-slate-300 backdrop-blur">
                  {item}
                </div>
              ))}
            </div>
          </div>

          <Card className="landing-preview relative overflow-hidden border-white/10 bg-slate-950/80 p-0">
            <div className="relative space-y-6 p-6 sm:p-8">
              <div className="flex flex-col items-center gap-3 text-center">
                <div>
                  <p className="text-xs uppercase tracking-[0.28em] text-slate-400">Live preview</p>
                  <h2 className="mt-2 text-2xl font-semibold text-white">A room that feels coordinated</h2>
                </div>
                <span className="landing-sync-tag rounded-full border border-brand-300/20 bg-brand-400/10 px-3 py-1 text-xs uppercase tracking-[0.24em] text-brand-100">
                  Sync on
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="landing-timer-panel rounded-[1.5rem] border border-white/10 bg-slate-950/55 p-4">
                  <p className="landing-panel-label text-xs uppercase tracking-[0.24em] text-slate-400">Timer</p>
                  <div className="mt-4 space-y-4">
                    <div>
                      <p className="landing-timer text-4xl font-semibold text-white font-mono">24:58</p>
                      <p className="landing-panel-caption mt-2 text-sm text-slate-400">Focus session active</p>
                    </div>
                    <div className="landing-progress-track h-2 w-full overflow-hidden rounded-full bg-white/8">
                      <div className="landing-progress-fill h-full w-[68%] rounded-full bg-gradient-to-r from-brand-300 via-brand-400 to-accent-300" />
                    </div>
                  </div>
                </div>

                <div className="rounded-[1.5rem] border border-white/10 bg-slate-950/55 p-4">
                  <p className="text-xs uppercase tracking-[0.24em] text-slate-400">Chat</p>
                  <div className="mt-4 space-y-3 text-sm text-slate-300">
                    <div className="landing-chat-message rounded-2xl bg-white/5 px-3 py-2">Live room messages appear here in real time.</div>
                    <div className="landing-chat-message landing-chat-message--accent rounded-2xl bg-brand-400/10 px-3 py-2 text-brand-50">No seeded chat history is shown.</div>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ['Live room', '1 clock for everyone'],
                  ['Task board', 'Creator assigns and tracks'],
                  ['Members', 'Join/leave updates in real time'],
                ].map(([title, description]) => (
                  <div key={title} className="landing-preview-item rounded-2xl border border-white/10 bg-white/5 p-4">
                    <p className="text-sm font-semibold text-white">{title}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{description}</p>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </section>

        <section className="landing-mode-grid mt-12 grid gap-5 lg:grid-cols-2">
          {modeCards.map((mode) => (
            <ModeCard key={mode.key} mode={mode} onOpenAuth={handleOpenAuth} />
          ))}
        </section>
      </main>
    </div>
  )
}