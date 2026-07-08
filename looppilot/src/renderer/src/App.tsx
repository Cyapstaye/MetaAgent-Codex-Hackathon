import { useCallback, useEffect, useRef, useState } from 'react'
import Home from './views/Home'
import Builder from './views/Builder'
import Run from './views/Run'
import SettingsModal from './views/Settings'
import DevBench from './views/DevBench'
import Preflight from './components/Preflight'
import MappingView from './views/Mapping'
import { emptyLoopSpec, type LoopSpec, type RunState, type SavedLoop } from '../../shared/schemas'
import type { ChatMessage, DisplayInfo, MappingDonePayload } from '../../shared/types'
import { api } from './lib/api'

type Route = 'home' | 'builder' | 'mapping' | 'run' | 'devbench' | 'preflight'

const STEPS: { key: Route; label: string }[] = [
  { key: 'builder', label: 'Plan' },
  { key: 'mapping', label: 'Map' },
  { key: 'run', label: 'Run' }
]

function App(): React.JSX.Element {
  const [route, setRoute] = useState<Route>('home')
  const [spec, setSpec] = useState<LoopSpec>(emptyLoopSpec())
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streamingText, setStreamingText] = useState<string | null>(null)
  const [chatBusy, setChatBusy] = useState(false)
  const [loops, setLoops] = useState<SavedLoop[]>([])
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  const [mappingResult, setMappingResult] = useState<MappingDonePayload | null>(null)
  const [runState, setRunState] = useState<RunState | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const streamBuf = useRef('')

  // subscriptions to main-process pushes
  useEffect(() => {
    const offDelta = api.onChatDelta(({ delta }) => {
      streamBuf.current += delta
      setStreamingText(streamBuf.current)
    })
    const offDone = api.onChatDone(({ fullText, error }) => {
      streamBuf.current = ''
      setStreamingText(null)
      setChatBusy(false)
      if (error) {
        const friendly =
          error === 'API_KEY_MISSING'
            ? 'No API key is configured. Add one from Settings in the top-right corner.'
            : `Error: ${error}`
        setMessages((prev) => [...prev, { role: 'assistant', content: `⚠️ ${friendly}` }])
      } else {
        setMessages((prev) => [...prev, { role: 'assistant', content: fullText }])
      }
    })
    const offSpec = api.onSpecUpdated((s) => setSpec(s))
    void api
      .loopsList()
      .then(setLoops)
      .catch(() => setLoops([]))
    // first-run preflight (§Ch4): surface missing permissions/deps up front
    void api.preflightCheck().then((s) => {
      if (!s.ok) setRoute('preflight')
    })
    const offRun = api.onRunEvent(({ state }) => setRunState(state))
    const offMapping = api.onMappingDone((payload) => {
      if (payload === null) {
        // ESC / failure / display-change invalidation. Only the mapping screen
        // navigates back to Builder (§2.2) — elsewhere just drop the stale result.
        setMappingResult(null)
        setRoute((r) => (r === 'mapping' ? 'builder' : r))
      } else {
        setMappingResult(payload)
        setRoute('mapping')
      }
    })
    return () => {
      offDelta()
      offDone()
      offSpec()
      offMapping()
      offRun()
    }
  }, [])

  const handleSend = useCallback((text: string) => {
    setMessages((prev) => [...prev, { role: 'user', content: text }])
    setChatBusy(true)
    streamBuf.current = ''
    setStreamingText('')
    void api.chatSend(text)
  }, [])

  const startNewLoop = useCallback((fromSpec?: LoopSpec) => {
    setMessages([])
    setStreamingText(null)
    setSpec(fromSpec ? { ...fromSpec } : emptyLoopSpec())
    void api.chatReset(fromSpec)
    setRoute('builder')
  }, [])

  const handleConfirm = useCallback(async () => {
    const { spec: confirmed, displays: d } = await api.specConfirm()
    setSpec(confirmed)
    setDisplays(d)
    setMappingResult(null)
    setRoute('mapping')
  }, [])

  // refresh the library whenever we come back home
  useEffect(() => {
    if (route === 'home') {
      void api
        .loopsList()
        .then(setLoops)
        .catch(() => {})
    }
  }, [route])

  const stepState = (key: Route): string => {
    const order: Route[] = ['builder', 'mapping', 'run']
    const cur = order.indexOf(route)
    const idx = order.indexOf(key)
    if (cur === -1) return ''
    if (idx === cur) return 'active'
    if (idx < cur) return 'done'
    return ''
  }

  return (
    <div className="app">
      <header className="app-header">
        {['builder', 'mapping', 'run'].includes(route) && (
          <div className="steps">
            {STEPS.map((s, i) => (
              <span key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {i > 0 && <span className="step-arrow">→</span>}
                <span className={`step ${stepState(s.key)}`}>{s.label}</span>
              </span>
            ))}
          </div>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button onClick={() => setRoute('devbench')}>DevBench</button>
          <button onClick={() => setShowSettings(true)}>⚙︎</button>
        </div>
      </header>
      <div className="view">
        {route === 'home' && (
          <Home
            loops={loops}
            onNewLoop={() => startNewLoop()}
            onRerun={(loop) => {
              void api.loopsLoad(loop.id).then((res) => {
                if (!res) return
                setSpec({ ...res.loop.spec, status: 'confirmed' })
                if (res.loop.mapping && res.verifyCrops) {
                  setMappingResult({ mapping: res.loop.mapping, verifyCrops: res.verifyCrops })
                } else {
                  setMappingResult(null)
                }
                setRoute('mapping')
              })
            }}
            onDuplicate={(loop) => startNewLoop(loop.spec)}
            onDelete={(loop) => {
              void api.loopsDelete(loop.id).then(setLoops)
            }}
          />
        )}
        {route === 'builder' && (
          <Builder
            spec={spec}
            messages={messages}
            streamingText={streamingText}
            chatDisabled={chatBusy}
            onSend={handleSend}
            onConfirm={() => void handleConfirm()}
          />
        )}
        {route === 'mapping' && (
          <MappingView
            spec={spec}
            displays={displays}
            result={mappingResult}
            onRunLoop={() => setRoute('run')}
          />
        )}
        {route === 'run' && <Run runState={runState} />}
        {route === 'devbench' && <DevBench />}
        {route === 'preflight' && (
          <Preflight onAllOk={() => setRoute('home')} onSkip={() => setRoute('home')} />
        )}
      </div>
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  )
}

export default App
