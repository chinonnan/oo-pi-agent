import { StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import 'antd/dist/reset.css'
import '@/app/globals.css'
import { AntProvider, type ThemeMode } from '@/components/ant-provider'
import { ChatPanel } from '@/components/chat-panel'

type MicroAppContainer = HTMLElement | ShadowRoot

type MicroAppProps = {
  container?: MicroAppContainer
  apiEndpoint?: string
  conversationsEndpoint?: string
  ownerId?: string
  embedded?: boolean
  sessionKey?: number
  theme?: ThemeMode
}

let root: Root | null = null
let mountElement: HTMLElement | null = null
let currentProps: MicroAppProps = {}

function resolveMountElement(container?: MicroAppContainer) {
  if (container instanceof HTMLElement && container.matches('#pi-agent-root')) return container
  const scope: ParentNode = container ?? document
  const element = scope.querySelector<HTMLElement>('#pi-agent-root')
  if (!element) throw new Error('pi-agent root container was not found')
  return element
}

function render(props: MicroAppProps = {}) {
  currentProps = { ...currentProps, ...props }
  mountElement = resolveMountElement(currentProps.container)
  const theme = currentProps.theme ?? 'light'
  mountElement.dataset.theme = theme
  const rootNode = mountElement.getRootNode()
  const styleContainer = rootNode instanceof ShadowRoot ? rootNode : null
  root ??= createRoot(mountElement)
  root.render(
    <StrictMode>
      <AntProvider popupContainer={mountElement} styleContainer={styleContainer} theme={theme}>
        <ChatPanel
          key={currentProps.sessionKey ?? 0}
          embedded={currentProps.embedded ?? true}
          apiEndpoint={currentProps.apiEndpoint}
          conversationsEndpoint={currentProps.conversationsEndpoint}
          ownerId={currentProps.ownerId}
          portalContainer={mountElement}
        />
      </AntProvider>
    </StrictMode>,
  )
}

export async function bootstrap() {}

export async function mount(props: MicroAppProps) {
  render(props)
}

export async function update(props: MicroAppProps) {
  render(props)
}

export async function unmount() {
  root?.unmount()
  root = null
  mountElement = null
  currentProps = {}
}

if (!window.__POWERED_BY_QIANKUN__) {
  render({
    embedded: false,
    apiEndpoint: '/pi-agent/api/chat',
    container: document.body,
  })
}

declare global {
  interface Window {
    __POWERED_BY_QIANKUN__?: boolean
  }
}
